import { useCallback, useEffect, useId, useMemo, useState } from 'react';
import { IconoDocumento, IconoDescargar, IconoVisto, IconoRefrescar } from '../Iconos';
import {
  ESTADOS_PAGO, numeroDeFactura, cuentasDeFactura, cobroDeFactura, nombreDeCobro,
  formaDePago, MAX_NOTA, MAX_ABONOS, AVISO_SIN_NCF,
} from '../../lib/factura';
import { pdfDeFactura, descargarArchivo, abrirEnPestana } from '../../lib/facturaPdf';
import { ajustesDeEnvio } from '../../lib/envio';
import SelectorDeCliente from './SelectorDeCliente';
import GarantiasDeFactura from './GarantiasDeFactura';
import { mensajeDeFallo } from '../../lib/errorApi';

const RUTA = '/api/orders?recurso=facturas';
const hoyISO = () => new Date().toISOString().slice(0, 10);
const ABONO_EN_BLANCO = { fecha: '', monto: '', metodo: '', referencia: '' };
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
  const [filtro, setFiltro] = useState('all');
  const [editando, setEditando] = useState(null);
  const [form, setForm] = useState(null);
  // El abono que se está escribiendo, aparte del formulario: hasta que se pulsa "Agregar" no es
  // un abono, es un renglón a medio llenar, y no tiene por qué entrar en lo que se guarda.
  const [nuevoAbono, setNuevoAbono] = useState(ABONO_EN_BLANCO);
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

  // El filtro va por el estado REAL de cobro, el de los abonos, no por la casilla guardada: la
  // pregunta que se hace delante de esta pantalla es "¿a quién hay que cobrarle?", y una factura
  // con la mitad entregada tiene que salir cuando se busca justo eso.
  const visibles = lista.filter((f) => {
    if (filtro !== 'all' && cobroDeFactura(f).estado !== filtro) return false;
    const q = busqueda.trim().toLowerCase();
    if (!q) return true;
    return `${numeroDeFactura(f)} ${f.cliente || ''} ${(f.lineas || []).map((l) => l.descripcion).join(' ')}`.toLowerCase().includes(q);
  });
  // Las cuentas de arriba miran el cobro real, no la casilla: una factura con la mitad
  // entregada no está ni cobrada ni por cobrar entera, y contarla a un lado o al otro miente
  // sobre el dinero que falta por entrar, que es justo lo que estas cuatro cifras existen para
  // decir. Así que lo que se suma son balances.
  const cobros = lista.map((f) => cobroDeFactura(f));
  const porCobrar = cobros.filter((c) => c.balance > 0);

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
      clienteRnc: f.clienteRnc || '', clienteId: f.clienteId || '', fecha: f.fecha || '', vendedor: f.vendedor || '',
      condicionPago: f.condicionPago || '', metodoPago: f.metodoPago || '', referenciaPago: f.referenciaPago || '',
      estadoPago: f.estadoPago || 'pendiente', nota: f.nota || '',
      descuento: Number(f.descuento || 0), envio: Number(f.envio || 0),
      abonos: (f.abonos || []).map((a) => ({ ...a })),
      // Los renglones entran en el formulario SOLO para poder escribirles la garantía y el
      // número de serie. Lo que se vendió y a qué precio no se toca aquí: eso lo fija el pedido
      // o el presupuesto del que salió la factura.
      lineas: (f.lineas || []).map((l) => ({ ...l })),
    });
    setNuevoAbono({ ...ABONO_EN_BLANCO, fecha: hoyISO() });
  };
  const cerrar = () => { setEditando(null); setForm(null); setNuevoAbono(ABONO_EN_BLANCO); };

  // Agregar y quitar abonos cambia el formulario, no la factura: nada viaja al servidor hasta
  // que se pulsa Guardar, igual que con el resto de los campos.
  const agregarAbono = () => {
    const monto = Number(nuevoAbono.monto);
    if (!Number.isFinite(monto) || monto <= 0) return showToast('El abono necesita un monto.');
    if (form.abonos.length >= MAX_ABONOS) return showToast(`No caben más de ${MAX_ABONOS} abonos en una factura.`);
    const abono = {
      id: `ab_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`,
      fecha: nuevoAbono.fecha || hoyISO(),
      monto,
      metodo: nuevoAbono.metodo.trim(),
      referencia: nuevoAbono.referencia.trim(),
    };
    setForm({ ...form, abonos: [...form.abonos, abono] });
    setNuevoAbono({ ...ABONO_EN_BLANCO, fecha: hoyISO() });
  };
  const quitarAbono = (id) => setForm({ ...form, abonos: form.abonos.filter((a) => a.id !== id) });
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
    const cobro = cobroDeFactura({ ...factura, ...form });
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
        {/* Una factura que salió de un pedido de WhatsApp trae el nombre tal como lo escribió el
            cliente. Traerlo de la agenda es lo que le pone el RNC, que es lo que la DGII pide. */}
        <SelectorDeCliente adminToken={adminToken} showToast={showToast} clienteId={form.clienteId} onElegir={(datos) => setForm({ ...form, ...datos })} />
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
        <GarantiasDeFactura lineas={form.lineas} fecha={form.fecha} onChange={(lineas) => setForm({ ...form, lineas })} />
        {/* Los abonos: lo que el cliente ha ido entregando a cuenta de esta factura.
            No se editan, se agregan y se quitan. Un abono es un hecho —entró este dinero este
            día—, y poder reescribirle el monto a uno ya apuntado convierte el historial de
            cobros en algo que no se puede defender delante del cliente. Si uno está mal, se
            quita y se vuelve a poner. */}
        <h3 className="subsection-title">Abonos</h3>
        <p className="hint" style={{ marginTop: -6 }}>
          Lo que el cliente ha entregado a cuenta. El balance sale solo, y cuando los abonos llegan al total la factura queda pagada sin tocar la casilla de estado.
        </p>
        {form.abonos.length > 0 && (
          <div className="order-product-lines">
            {form.abonos.map((a) => (
              <div className="order-product-line abono-fila" key={a.id}>
                <label>Fecha<input value={fechaCorta(a.fecha)} readOnly /></label>
                <label>Monto<input className="mono" value={money(a.monto, monedaForm)} readOnly /></label>
                <label>Forma de pago<input value={a.metodo || '—'} readOnly /></label>
                <label>Referencia<input value={a.referencia || '—'} readOnly /></label>
                <button type="button" className="icon-btn danger-icon" title="Quitar este abono" aria-label={`Quitar el abono de ${money(a.monto, monedaForm)}`} onClick={() => quitarAbono(a.id)}>✕</button>
              </div>
            ))}
          </div>
        )}
        <div className="order-product-line abono-fila abono-nuevo">
          <label htmlFor={`${uid}-ab-fecha`}>Fecha<input id={`${uid}-ab-fecha`} type="date" value={nuevoAbono.fecha} onChange={(e) => setNuevoAbono({ ...nuevoAbono, fecha: e.target.value })} /></label>
          <label htmlFor={`${uid}-ab-monto`}>Monto<input id={`${uid}-ab-monto`} type="number" min="0" step="0.01" placeholder="0.00" value={nuevoAbono.monto} onChange={(e) => setNuevoAbono({ ...nuevoAbono, monto: e.target.value })} /></label>
          <label htmlFor={`${uid}-ab-metodo`}>Forma de pago<input id={`${uid}-ab-metodo`} value={nuevoAbono.metodo} placeholder="Transferencia, efectivo…" onChange={(e) => setNuevoAbono({ ...nuevoAbono, metodo: e.target.value })} /></label>
          <label htmlFor={`${uid}-ab-ref`}>Referencia<input id={`${uid}-ab-ref`} value={nuevoAbono.referencia} placeholder="Número de operación" onChange={(e) => setNuevoAbono({ ...nuevoAbono, referencia: e.target.value })} /></label>
          <button type="button" className="icon-btn" title="Agregar este abono" aria-label="Agregar este abono" onClick={agregarAbono}>+</button>
        </div>

        <div className="cotizacion-cuentas">
          <div><span>Subtotal</span><strong className="mono">{money(cuentas.subtotal, monedaForm)}</strong></div>
          {cuentas.tasa > 0 && <div><span>ITBIS {cuentas.tasa}%{cuentas.incluido ? ' (incluido en los precios)' : ''}</span><strong className="mono">{money(cuentas.itbis, monedaForm)}</strong></div>}
          {cuentas.descuento > 0 && <div><span>Descuento</span><strong className="mono">−{money(cuentas.descuento, monedaForm)}</strong></div>}
          {cuentas.envio > 0 && <div><span>Envío</span><strong className="mono">{money(cuentas.envio, monedaForm)}</strong></div>}
          <div className="cotizacion-cuentas-total"><span>Total</span><strong className="mono">{money(cuentas.total, monedaForm)}</strong></div>
          {/* Debajo del total, no entre las filas de arriba: un abono no abarata la venta. */}
          {cobro.abonos.length > 0 && <div><span>Abonado</span><strong className="mono">−{money(cobro.abonado, monedaForm)}</strong></div>}
          {cobro.abonos.length > 0 && <div className="cotizacion-cuentas-total"><span>Balance</span><strong className="mono">{money(cobro.balance, monedaForm)}</strong></div>}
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
        <div className="stat-card"><span>Monto por cobrar</span><strong>{money(porCobrar.reduce((s, c) => s + c.balance, 0), monedaTienda)}</strong></div>
        <div className="stat-card"><span>Cobrado</span><strong>{money(cobros.reduce((s, c) => s + (c.total - c.balance), 0), monedaTienda)}</strong></div>
      </div>

      <div className="orders-toolbar">
        <div className="orders-search">
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true"><circle cx="11" cy="11" r="7" /><path d="m20 20-4-4" /></svg>
          <input value={busqueda} onChange={(e) => setBusqueda(e.target.value)} aria-label="Buscar facturas" placeholder="Buscar por número, cliente o renglón…" />
          <button type="button" className="search-clear" aria-label="Limpiar búsqueda" onClick={() => setBusqueda('')} style={{ visibility: busqueda ? 'visible' : 'hidden' }}>✕</button>
        </div>
        <select className="order-filter" aria-label="Filtrar por estado de cobro" value={filtro} onChange={(e) => setFiltro(e.target.value)}>
          <option value="all">Todas</option>
          <option value="pendiente">Pendientes</option>
          <option value="parcial">Abonadas</option>
          <option value="pagada">Pagadas</option>
        </select>
        <button className="btn-secondary refresh-btn" onClick={() => { setCargando(true); cargar(); }}><IconoRefrescar size={14} /> Actualizar</button>
      </div>

      {errorCarga ? (
        <div className="orders-error"><div className="error-icon">!</div><h3>Facturas no disponibles</h3><p>{errorCarga}</p><button className="btn-secondary" onClick={() => { setCargando(true); cargar(); }}>Reintentar</button></div>
      ) : cargando ? (
        <div className="empty-state" style={{ padding: 30 }}><p>Cargando facturas…</p></div>
      ) : visibles.length === 0 ? (
        <div className="empty-state orders-empty">
          <div className="glyph"><IconoDocumento size={34} /></div>
          {/* Con un filtro puesto, "todavía no has facturado nada" sería mentira: lo que no hay
              es ninguna factura EN ESE ESTADO, que además suele ser una buena noticia. */}
          <h3>{busqueda || filtro !== 'all' ? 'No encontramos resultados' : 'Todavía no has facturado nada'}</h3>
          <p>{busqueda ? 'Prueba con otro término.' : filtro !== 'all' ? 'No hay ninguna factura en ese estado.' : 'Desde una orden o una cotización aceptada, pulsa «Facturar».'}</p>
        </div>
      ) : (
        <div className="orders-table-wrap">
          <table className="orders-table">
            <thead><tr>{['Número', 'Cliente', 'Renglones', 'Total', 'Estado', 'Fecha', ''].map((h) => <th key={h}>{h}</th>)}</tr></thead>
            <tbody>{visibles.map((f) => {
              const cuentas = cuentasDeFactura(f);
              const cobro = cobroDeFactura(f);
              return (
                <tr key={f.id}>
                  <td className="mono order-id">{numeroDeFactura(f)}</td>
                  <td><strong>{f.cliente}</strong>{formaDePago(f) && <small>{formaDePago(f)}</small>}</td>
                  <td className="order-products-cell">{(f.lineas || []).map((l) => `${l.descripcion} ×${l.cantidad}`).join(', ')}</td>
                  <td className="mono"><strong>{money(cuentas.total, f.moneda || monedaTienda)}</strong>{cuentas.envio > 0 && <small className="order-envio">envío {money(cuentas.envio, f.moneda || monedaTienda)}</small>}{cuentas.descuento > 0 && <small className="order-envio">descuento −{money(cuentas.descuento, f.moneda || monedaTienda)}</small>}{cobro.estado === 'parcial' && <small className="order-balance">abonado {money(cobro.abonado, f.moneda || monedaTienda)} · falta {money(cobro.balance, f.moneda || monedaTienda)}</small>}</td>
                  <td>
                    {/* La casilla guarda pendiente o pagada; "abonada" no se guarda, sale de los
                        abonos. Por eso cuando hay abonos se enseña el estado real al lado del
                        desplegable en vez de meterlo dentro: elegir "Abonada" a mano no
                        significaría nada, y el desplegable seguiría teniendo que decir qué hay
                        guardado de verdad. */}
                    <select className={`status-select status-fac-${f.estadoPago}`} aria-label={`Estado de la factura ${numeroDeFactura(f)}`} value={f.estadoPago} onChange={(e) => cambiarEstado(f, e.target.value)}>
                      {ESTADOS_PAGO.map((e2) => <option key={e2.valor} value={e2.valor}>{e2.nombre}</option>)}
                    </select>
                    {cobro.estado !== f.estadoPago && <small className="estado-real">{nombreDeCobro(cobro.estado)}</small>}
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
