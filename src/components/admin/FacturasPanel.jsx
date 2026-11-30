import { useCallback, useEffect, useId, useMemo, useState } from 'react';
import { IconoDocumento, IconoDescargar, IconoVisto, IconoRefrescar } from '../Iconos';
import {
  ESTADOS_PAGO, numeroDeFactura, cuentasDeFactura, formaDePago, MAX_NOTA, AVISO_SIN_NCF,
} from '../../lib/factura';
import { pdfDeFactura, descargarArchivo, abrirEnPestana } from '../../lib/facturaPdf';
import { ajustesDeEnvio } from '../../lib/envio';
import { mensajeDeFallo } from '../../lib/errorApi';

const RUTA = '/api/orders?recurso=facturas';
const money = (n, moneda = 'RD$') => `${moneda} ${Number(n || 0).toLocaleString('es-DO', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const fechaCorta = (iso) => { const [a, m, d] = String(iso || '').split('-'); return a ? `${d}/${m}/${a}` : ''; };

// Las facturas emitidas. No se crean desde aquí: nacen de un pedido o de un presupuesto, que es
// donde está la venta. Aquí se ven, se bajan, se marcan cobradas y se corrigen los datos del
// documento —un nombre mal escrito, la referencia de la transferencia—, pero NO los renglones:
// lo que se vendió lo fija el origen, y una factura cuyos renglones se pueden reescribir deja
// de servir para lo que sirve una factura.
export default function FacturasPanel({ adminToken, settings, showToast }) {
  const [lista, setLista] = useState([]);
  const [cargando, setCargando] = useState(true);
  const [errorCarga, setErrorCarga] = useState('');
  const [busqueda, setBusqueda] = useState('');
  const [editando, setEditando] = useState(null);
  const [form, setForm] = useState(null);
  const [ocupado, setOcupado] = useState(false);
  const uid = useId();
  const monedaTienda = (settings && settings.currency) || 'RD$';
  const headers = useMemo(() => ({ Authorization: `Bearer ${adminToken}`, 'Content-Type': 'application/json' }), [adminToken]);

  const cargar = useCallback(async () => {
    try {
      const r = await fetch(RUTA, { headers });
      const data = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(mensajeDeFallo(r, data, 'No se pudieron cargar las facturas.'));
      setErrorCarga('');
      setLista(data.facturas || []);
    } catch (e) { setErrorCarga(e.message); showToast(e.message); } finally { setCargando(false); }
  }, [headers, showToast]);

  // eslint-disable-next-line react/set-state-in-effect
  useEffect(() => { cargar(); }, [cargar]);

  const visibles = lista.filter((f) => {
    const q = busqueda.trim().toLowerCase();
    if (!q) return true;
    return `${numeroDeFactura(f)} ${f.cliente || ''} ${(f.lineas || []).map((l) => l.descripcion).join(' ')}`.toLowerCase().includes(q);
  });
  const pagadas = lista.filter((f) => f.estadoPago === 'pagada');
  const porCobrar = lista.filter((f) => f.estadoPago !== 'pagada');

  const ver = async (factura) => {
    const pestana = window.open('', '_blank');
    setOcupado(true);
    try {
      const { abierta } = await abrirEnPestana(pestana, () => pdfDeFactura(factura, settings));
      if (!abierta) showToast('Tu navegador bloqueó la pestaña, así que la descargué.');
    } catch (e) {
      console.error('pdf de factura', e);
      if (pestana && !pestana.closed) pestana.close();
      showToast('No se pudo generar el PDF.');
    } finally { setOcupado(false); }
  };

  const descargar = async (factura) => {
    setOcupado(true);
    try {
      const { blob, nombre } = await pdfDeFactura(factura, settings);
      descargarArchivo(blob, nombre);
      showToast('PDF descargado');
    } catch (e) { console.error('pdf de factura', e); showToast('No se pudo generar el PDF.'); } finally { setOcupado(false); }
  };

  // Guardar manda la factura ENTERA, renglones incluidos: el servidor valida que no venga
  // vacía, y así una edición de los datos del documento no puede borrar lo que se vendió.
  const guardarCambios = async (factura, cambios) => {
    try {
      const r = await fetch(RUTA, { method: 'PUT', headers, body: JSON.stringify({ ...factura, ...cambios, id: factura.id }) });
      const data = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(mensajeDeFallo(r, data, 'No se pudo guardar la factura.'));
      await cargar();
      return true;
    } catch (e) { showToast(e.message); return false; }
  };

  const cambiarEstado = (f, estadoPago) => guardarCambios(f, { estadoPago });

  const eliminar = async (f) => {
    if (!confirm(`¿Eliminar la factura ${numeroDeFactura(f)}?\n\nSu número no se reutiliza: la siguiente seguirá la cuenta donde iba.`)) return;
    try {
      const r = await fetch(RUTA, { method: 'DELETE', headers, body: JSON.stringify({ id: f.id }) });
      if (!r.ok) throw new Error('No se pudo eliminar la factura.');
      showToast('Factura eliminada');
      await cargar();
    } catch (e) { showToast(e.message); }
  };

  const editar = (f) => {
    setEditando(f.id);
    setForm({
      cliente: f.cliente || '', clienteDireccion: f.clienteDireccion || '', clienteTelefono: f.clienteTelefono || '',
      clienteRnc: f.clienteRnc || '', fecha: f.fecha || '', vendedor: f.vendedor || '',
      condicionPago: f.condicionPago || '', metodoPago: f.metodoPago || '', referenciaPago: f.referenciaPago || '',
      estadoPago: f.estadoPago || 'pendiente', nota: f.nota || '',
      descuento: Number(f.descuento || 0), envio: Number(f.envio || 0),
    });
  };
  const cerrar = () => { setEditando(null); setForm(null); };
  const guardarEdicion = async () => {
    if (!form.cliente.trim()) return showToast('La factura necesita un cliente.');
    setOcupado(true);
    const factura = lista.find((f) => f.id === editando);
    const ok = await guardarCambios(factura, form);
    setOcupado(false);
    if (ok) { showToast('Factura actualizada'); cerrar(); }
  };

  if (editando && form) {
    const factura = lista.find((f) => f.id === editando) || {};
    // Las cuentas se recalculan con lo que hay escrito AHORA, no con lo guardado: el envío y el
    // descuento mueven el total, y se ve moverse antes de guardar. El servidor vuelve a hacer
    // esta misma cuenta al recibir el PUT, así que lo de aquí es solo para mirar.
    const cuentas = cuentasDeFactura({ ...factura, ...form });
    const monedaForm = factura.moneda || monedaTienda;
    const zonas = ajustesDeEnvio(settings).zonas;
    // Qué zona corresponde al monto escrito. Si dos zonas cuestan lo mismo gana la primera: da
    // igual, porque lo que se guarda es el monto, no la zona.
    const zonaQueCuadra = (zonas.find((z) => z.precio > 0 && z.precio === Number(form.envio)) || {}).id || '';
    return (
      <div>
        <div className="panel-head">
          <div>
            <span className="section-kicker">FACTURAS</span>
            <h2>Factura {numeroDeFactura(factura)}</h2>
            <p className="admin-subtitle">Se corrigen los datos del documento. Lo que se vendió lo fija el pedido o el presupuesto del que salió.</p>
          </div>
          <button className="icon-btn" aria-label="Cerrar" onClick={cerrar}>✕</button>
        </div>
        <div className="form-grid">
          <label htmlFor={`${uid}-cliente`}>Cliente<input id={`${uid}-cliente`} value={form.cliente} onChange={(e) => setForm({ ...form, cliente: e.target.value })} /></label>
          <label htmlFor={`${uid}-rnc`}>RNC del cliente<input id={`${uid}-rnc`} value={form.clienteRnc} placeholder="Opcional" onChange={(e) => setForm({ ...form, clienteRnc: e.target.value })} /></label>
          <label htmlFor={`${uid}-dir`}>Dirección<input id={`${uid}-dir`} value={form.clienteDireccion} onChange={(e) => setForm({ ...form, clienteDireccion: e.target.value })} /></label>
          <label htmlFor={`${uid}-tel`}>Teléfono<input id={`${uid}-tel`} value={form.clienteTelefono} inputMode="tel" onChange={(e) => setForm({ ...form, clienteTelefono: e.target.value })} /></label>
          <label htmlFor={`${uid}-fecha`}>Fecha de emisión<input id={`${uid}-fecha`} type="date" value={form.fecha} onChange={(e) => setForm({ ...form, fecha: e.target.value })} /></label>
          <label htmlFor={`${uid}-vendedor`}>Vendedor<input id={`${uid}-vendedor`} value={form.vendedor} onChange={(e) => setForm({ ...form, vendedor: e.target.value })} /></label>
          <label htmlFor={`${uid}-cond`}>Condición de pago<input id={`${uid}-cond`} value={form.condicionPago} onChange={(e) => setForm({ ...form, condicionPago: e.target.value })} /></label>
          <label htmlFor={`${uid}-estado`}>Estado<select id={`${uid}-estado`} value={form.estadoPago} onChange={(e) => setForm({ ...form, estadoPago: e.target.value })}>{ESTADOS_PAGO.map((e2) => <option key={e2.valor} value={e2.valor}>{e2.nombre}</option>)}</select></label>
          <label htmlFor={`${uid}-metodo`}>Forma de pago<input id={`${uid}-metodo`} value={form.metodoPago} placeholder="Transferencia, efectivo…" onChange={(e) => setForm({ ...form, metodoPago: e.target.value })} /></label>
          <label htmlFor={`${uid}-ref`}>Referencia<input id={`${uid}-ref`} value={form.referenciaPago} placeholder="Número de operación" onChange={(e) => setForm({ ...form, referenciaPago: e.target.value })} /></label>
          {/* Envío y descuento se aplican SOBRE el total, no dentro del impuesto: así es como
              los calculó el pedido, y si aquí se gravaran, la factura y la orden dirían cifras
              distintas por la misma venta. Por eso tampoco son un renglón más. */}
          <label htmlFor={`${uid}-envio`}>Envío<input id={`${uid}-envio`} type="number" min="0" step="0.01" value={form.envio} onChange={(e) => setForm({ ...form, envio: e.target.value })} /></label>
          {zonas.length > 0 && (
            <label htmlFor={`${uid}-zona`}>Cobrar la zona
              <select id={`${uid}-zona`} value={zonaQueCuadra} onChange={(e) => { const z = zonas.find((x) => x.id === e.target.value); setForm({ ...form, envio: z ? z.precio : 0 }); }}>
                <option value="">Monto a mano</option>
                {zonas.map((z) => <option key={z.id} value={z.id}>{z.nombre} — {money(z.precio, monedaForm)}</option>)}
              </select>
            </label>
          )}
          <label htmlFor={`${uid}-desc`}>Descuento<input id={`${uid}-desc`} type="number" min="0" step="0.01" value={form.descuento} onChange={(e) => setForm({ ...form, descuento: e.target.value })} /></label>
          <label htmlFor={`${uid}-nota`}>Nota<textarea id={`${uid}-nota`} rows={3} maxLength={MAX_NOTA} value={form.nota} onChange={(e) => setForm({ ...form, nota: e.target.value })} /></label>
        </div>
        <div className="cotizacion-cuentas">
          <div><span>Subtotal</span><strong className="mono">{money(cuentas.subtotal, monedaForm)}</strong></div>
          {cuentas.tasa > 0 && <div><span>ITBIS {cuentas.tasa}%{cuentas.incluido ? ' (incluido en los precios)' : ''}</span><strong className="mono">{money(cuentas.itbis, monedaForm)}</strong></div>}
          {cuentas.descuento > 0 && <div><span>Descuento</span><strong className="mono">−{money(cuentas.descuento, monedaForm)}</strong></div>}
          {cuentas.envio > 0 && <div><span>Envío</span><strong className="mono">{money(cuentas.envio, monedaForm)}</strong></div>}
          <div className="cotizacion-cuentas-total"><span>Total</span><strong className="mono">{money(cuentas.total, monedaForm)}</strong></div>
        </div>
        <div className="form-actions">
          <button className="btn-secondary" onClick={cerrar}>Cancelar</button>
          <button className="btn-primary" disabled={ocupado} onClick={guardarEdicion}>Guardar</button>
        </div>
      </div>
    );
  }

  return (
    <div className="orders-panel">
      <div className="panel-head">
        <div>
          <span className="section-kicker">VENTAS</span>
          <h2>Facturas</h2>
          <p className="admin-subtitle">Salen de un pedido o de un presupuesto. {AVISO_SIN_NCF}</p>
        </div>
      </div>

      <div className="orders-stats">
        <div className="stat-card"><span>Facturas</span><strong>{lista.length}</strong></div>
        <div className="stat-card"><span>Por cobrar</span><strong>{porCobrar.length}</strong></div>
        <div className="stat-card"><span>Monto por cobrar</span><strong>{money(porCobrar.reduce((s, f) => s + Number(f.total || 0), 0), monedaTienda)}</strong></div>
        <div className="stat-card"><span>Cobrado</span><strong>{money(pagadas.reduce((s, f) => s + Number(f.total || 0), 0), monedaTienda)}</strong></div>
      </div>

      <div className="orders-toolbar">
        <div className="orders-search">
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true"><circle cx="11" cy="11" r="7" /><path d="m20 20-4-4" /></svg>
          <input value={busqueda} onChange={(e) => setBusqueda(e.target.value)} aria-label="Buscar facturas" placeholder="Buscar por número, cliente o renglón…" />
          <button type="button" className="search-clear" aria-label="Limpiar búsqueda" onClick={() => setBusqueda('')} style={{ visibility: busqueda ? 'visible' : 'hidden' }}>✕</button>
        </div>
        <button className="btn-secondary refresh-btn" onClick={() => { setCargando(true); cargar(); }}><IconoRefrescar size={14} /> Actualizar</button>
      </div>

      {errorCarga ? (
        <div className="orders-error"><div className="error-icon">!</div><h3>Facturas no disponibles</h3><p>{errorCarga}</p><button className="btn-secondary" onClick={() => { setCargando(true); cargar(); }}>Reintentar</button></div>
      ) : cargando ? (
        <div className="empty-state" style={{ padding: 30 }}><p>Cargando facturas…</p></div>
      ) : visibles.length === 0 ? (
        <div className="empty-state orders-empty">
          <div className="glyph"><IconoDocumento size={34} /></div>
          <h3>{busqueda ? 'No encontramos resultados' : 'Todavía no has facturado nada'}</h3>
          <p>{busqueda ? 'Prueba con otro término.' : 'Desde una orden o una cotización aceptada, pulsa «Facturar».'}</p>
        </div>
      ) : (
        <div className="orders-table-wrap">
          <table className="orders-table">
            <thead><tr>{['Número', 'Cliente', 'Renglones', 'Total', 'Estado', 'Fecha', ''].map((h) => <th key={h}>{h}</th>)}</tr></thead>
            <tbody>{visibles.map((f) => {
              const cuentas = cuentasDeFactura(f);
              return (
                <tr key={f.id}>
                  <td className="mono order-id">{numeroDeFactura(f)}</td>
                  <td><strong>{f.cliente}</strong>{formaDePago(f) && <small>{formaDePago(f)}</small>}</td>
                  <td className="order-products-cell">{(f.lineas || []).map((l) => `${l.descripcion} ×${l.cantidad}`).join(', ')}</td>
                  <td className="mono"><strong>{money(cuentas.total, f.moneda || monedaTienda)}</strong>{cuentas.envio > 0 && <small className="order-envio">envío {money(cuentas.envio, f.moneda || monedaTienda)}</small>}{cuentas.descuento > 0 && <small className="order-envio">descuento −{money(cuentas.descuento, f.moneda || monedaTienda)}</small>}</td>
                  <td>
                    <select className={`status-select status-fac-${f.estadoPago}`} aria-label={`Estado de la factura ${numeroDeFactura(f)}`} value={f.estadoPago} onChange={(e) => cambiarEstado(f, e.target.value)}>
                      {ESTADOS_PAGO.map((e2) => <option key={e2.valor} value={e2.valor}>{e2.nombre}</option>)}
                    </select>
                  </td>
                  <td className="order-date">{fechaCorta(f.fecha)}</td>
                  <td className="order-actions">
                    <button className="btn-secondary" disabled={ocupado} title="Abrir el PDF en otra pestaña" onClick={() => ver(f)}><IconoVisto size={14} /> Ver</button>
                    <button className="btn-secondary" disabled={ocupado} title="Descargar el PDF" onClick={() => descargar(f)}><IconoDescargar size={14} /> Descargar</button>
                    <button className="btn-secondary" onClick={() => editar(f)}>Editar</button>
                    <button className="icon-btn danger-icon" title="Eliminar" aria-label={`Eliminar la factura ${numeroDeFactura(f)}`} onClick={() => eliminar(f)}>
                      <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true"><path d="M3 6h18M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2m3 0-1 14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2L4 6" /></svg>
                    </button>
                  </td>
                </tr>
              );
            })}</tbody>
          </table>
        </div>
      )}
    </div>
  );
}
