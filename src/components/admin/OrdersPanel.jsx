import { useCallback, useEffect, useId, useMemo, useState } from 'react';
import { IconoCaja, IconoRefrescar, IconoDocumento } from '../Iconos';
import PagoForm from './PagoForm';
import { limpiarPago, resumenDePago } from '../../lib/pago';
import { mensajeDeFallo } from '../../lib/errorApi';
import SelectorDeCliente from './SelectorDeCliente';
import { datosParaOrden } from '../../lib/clientes';

const STATUS = { pending: 'Pendiente', paid: 'Pagado', shipped: 'Enviado', completed: 'Completado', cancelled: 'Cancelado' };
const money = (n, currency = 'RD$') => `${currency} ${Number(n || 0).toLocaleString('es-DO', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

function ProductRows({ products, catalog, onChange, onRemove }) {
  const uid = useId();
  const addProduct = (value) => {
    if (!value) return;
    const [id, rawVariantId] = String(value).split('::');
    const variantId = rawVariantId || null;
    const p = catalog.find((item) => item.id === id);
    if (!p) return;
    const variante = variantId ? (p.variants || []).find((v) => v.id === variantId) : null;
    if (variantId && !variante) return;
    const precio = Number(variante ? variante.price : p.price) || 0;
    const mismo = (item) => item.productId === id && (item.variantId || null) === variantId;
    const existing = products.find(mismo);
    if (existing) onChange(products.map((item) => mismo(item) ? { ...item, quantity: item.quantity + 1, subtotal: (item.quantity + 1) * item.unitPrice } : item));
    else onChange([...products, { productId: p.id, variantId, ...(variante ? { variantAxis: p.variantAxis || 'Variante', variantLabel: variante.label } : {}), name: p.name, quantity: 1, unitPrice: precio, subtotal: precio }]);
  };
  const update = (index, field, value) => onChange(products.map((item, i) => { if (i !== index) return item; const next = { ...item, [field]: field === 'quantity' ? Math.max(1, Math.floor(Number(value) || 1)) : Math.max(0, Number(value) || 0) }; next.subtotal = next.quantity * next.unitPrice; return next; }));
  return <div><div className="order-product-picker"><label htmlFor={`${uid}-add`}>Agregar producto<select id={`${uid}-add`} defaultValue="" onChange={(e) => { addProduct(e.target.value); e.target.value = ''; }}><option value="">Seleccionar producto…</option>{catalog.flatMap((p) => (Array.isArray(p.variants) && p.variants.length
      ? p.variants.map((v) => <option key={`${p.id}::${v.id}`} value={`${p.id}::${v.id}`}>{p.name} · {v.label} — {money(v.price)}</option>)
      : [<option key={p.id} value={`${p.id}::`}>{p.name} — {money(p.price)}</option>]))}</select></label></div>{products.length === 0 ? <div className="empty-state" style={{ padding: 20 }}><p>No hay productos en esta orden.</p></div> : <div className="order-product-lines">{products.map((item, index) => <div className="order-product-line" key={`${item.productId}-${index}`}><label htmlFor={`${uid}-${index}-name`}>Producto<input id={`${uid}-${index}-name`} value={item.variantLabel ? `${item.name} · ${item.variantLabel}` : item.name} readOnly /></label><label htmlFor={`${uid}-${index}-qty`}>Cantidad<input id={`${uid}-${index}-qty`} type="number" min="1" value={item.quantity} onChange={(e) => update(index, 'quantity', e.target.value)} /></label><label htmlFor={`${uid}-${index}-price`}>Precio<input id={`${uid}-${index}-price`} type="number" min="0" step="0.01" value={item.unitPrice} onChange={(e) => update(index, 'unitPrice', e.target.value)} /></label><label htmlFor={`${uid}-${index}-subtotal`}>Subtotal<input id={`${uid}-${index}-subtotal`} value={money(item.subtotal)} readOnly /></label><button type="button" className="icon-btn danger-icon" title="Eliminar producto" onClick={() => onRemove(index)}>✕</button></div>)}</div>}</div>;
}

export default function OrdersPanel({ adminToken, products: catalog, settings, showToast, onInventoryChanged, ordenDestacada }) {
  const [orders, setOrders] = useState([]); const [loading, setLoading] = useState(true); const [filter, setFilter] = useState('all'); const [search, setSearch] = useState(''); const [editing, setEditing] = useState(null); const [form, setForm] = useState(null); const [loadError, setLoadError] = useState(''); const uid = useId();
  const headers = useMemo(() => ({ Authorization: `Bearer ${adminToken}`, 'Content-Type': 'application/json' }), [adminToken]);
  // No toca el estado antes del await: si lo hiciera, llamarla desde un efecto encadenaria un
  // render extra. El indicador de carga lo enciende quien recarga a mano (refrescar).
  const load = useCallback(async () => { try { const r = await fetch('/api/orders', { headers }); const data = await r.json().catch(() => ({})); if (!r.ok) throw new Error(mensajeDeFallo(r, data, 'No se pudieron cargar las órdenes.')); setLoadError(''); setOrders(data.orders || []); } catch (e) { setLoadError(e.message); showToast(e.message); } finally { setLoading(false); } }, [headers, showToast]);
  const refrescar = useCallback(() => { setLoading(true); load(); }, [load]);
  // Cargar datos al montar es el caso que la propia regla exime (sincronizar con un sistema
  // externo): load no toca el estado antes del await, pero la regla no puede verlo.
  // eslint-disable-next-line react/set-state-in-effect
  useEffect(() => { load(); }, [load]);

  // Venir desde el aviso de un pedido: saltar a su fila y marcarla un momento.
  //
  // Se espera a que la lista este cargada, no a que llegue la prop: al abrir desde el aviso
  // las dos cosas pasan a la vez y la fila todavia no existe en la pagina.
  //
  // La marca se quita sola a los seis segundos. Dejarla fija haria creer que ese pedido tiene
  // algo distinto a los demas cuando lo unico que pasa es que se llego por ahi.
  const [destacada, setDestacada] = useState('');
  // eslint-disable-next-line react/set-state-in-effect
  useEffect(() => {
    if (!ordenDestacada || loading) return undefined;
    if (!orders.some((o) => o.id === ordenDestacada)) {
      // Lo normal es que lo haya borrado el propio dueño desde otro dispositivo. Decirlo es
      // mejor que dejarlo mirando una lista sin entender por que no pasa nada.
      showToast('Ese pedido ya no está en la lista.');
      return undefined;
    }
    setDestacada(ordenDestacada);
    const fila = document.querySelector(`[data-orden="${ordenDestacada}"]`);
    if (fila && fila.scrollIntoView) fila.scrollIntoView({ block: 'center', behavior: 'smooth' });
    const reloj = setTimeout(() => setDestacada(''), 6000);
    return () => clearTimeout(reloj);
    // showToast fuera de las dependencias: cambia de identidad en cada render del padre y
    // volveria a disparar el salto mientras se mira el pedido.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ordenDestacada, loading, orders]);
  const today = new Date().toISOString().slice(0, 10); const todayOrders = orders.filter((o) => String(o.createdAt || '').slice(0, 10) === today); const revenueToday = todayOrders.reduce((s, o) => s + Number(o.total || 0), 0); const pending = orders.filter((o) => o.status === 'pending').length;
  const visible = orders.filter((o) => { const q = search.trim().toLowerCase(); const haystack = `${o.id || ''} ${o.customerName || ''} ${o.phone || ''} ${(o.products || []).map((p) => p.name).join(' ')}`.toLowerCase(); return (filter === 'all' || o.status === filter) && (!q || haystack.includes(q)); });
  const startNew = () => { setEditing('new'); setForm({ customerName: '', phone: '', clienteId: '', notes: '', status: 'pending', products: [], pago: { metodo: '', referencia: '', evidencias: [] } }); };
  const startEdit = (order) => { setEditing(order.id); setForm({ pago: { metodo: (order.pago && order.pago.metodo) || '', referencia: (order.pago && order.pago.referencia) || '', evidencias: (order.pago && order.pago.evidencias) || [] }, customerName: order.customerName || '', phone: order.phone || '', clienteId: order.clienteId || '', notes: order.notes || '', status: order.status || 'pending', products: (order.products || []).map((p) => ({ ...p })) }); };
  const save = async () => { if (!form.customerName.trim()) return showToast('El nombre del cliente es obligatorio.'); if (!form.products.length) return showToast('Agrega al menos un producto.'); const method = editing === 'new' ? 'POST' : 'PUT'; const pago = limpiarPago(form.pago); const body = editing === 'new' ? { ...form, pago } : { ...form, pago, id: editing }; try { const r = await fetch('/api/orders', { method, headers, body: JSON.stringify(body) }); const data = await r.json().catch(() => ({})); if (!r.ok) throw new Error(data.message || data.error || 'No se pudo guardar la orden.'); showToast(editing === 'new' ? 'Orden creada' : 'Orden actualizada'); setEditing(null); setForm(null); await load(); onInventoryChanged?.(); } catch (e) { showToast(e.message); } };
  // Facturar la orden. El servidor emite la factura y marca la orden en la misma llamada: con
  // dos llamadas, un fallo en la segunda deja una factura emitida y una orden que no lo sabe, y
  // la siguiente pulsacion emite otra. Dos facturas por la misma venta es un problema contable.
  const facturar = async (order) => {
    if (!confirm(`Se emitirá una factura a nombre de ${order.customerName} por ${money(order.total, (settings || {}).currency)}.\n\n¿Continuar?`)) return;
    try {
      const r = await fetch('/api/orders?recurso=facturas', { method: 'POST', headers, body: JSON.stringify({ accion: 'desde-orden', id: order.id }) });
      const data = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(mensajeDeFallo(r, data, 'No se pudo emitir la factura.'));
      showToast('Factura emitida');
      await load();
    } catch (e) { showToast(e.message); }
  };

  const remove = async (id) => { if (!confirm('¿Eliminar esta orden?')) return; try { const r = await fetch('/api/orders', { method: 'DELETE', headers, body: JSON.stringify({ id }) }); if (!r.ok) throw new Error('No se pudo eliminar la orden.'); showToast('Orden eliminada'); await load(); } catch (e) { showToast(e.message); } };
  // Pasar a "Completado" DESCUENTA el inventario y no se puede deshacer. Hasta ahora eso
  // pasaba con un gesto de desplegable, sin avisar; borrar una orden sí preguntaba, y borrar no
  // toca el stock. Se pregunta solo en ese paso, no en los demás: un aviso en cada cambio de
  // estado se convierte en un botón que se pulsa sin leer.
  const quickStatus = async (order, status) => {
    if (status === 'completed' && !order.inventoryDeducted) {
      const cuantos = (order.products || []).reduce((s, p) => s + Number(p.quantity || 0), 0);
      if (!confirm(`Al completar esta orden se descontarán ${cuantos} ${cuantos === 1 ? 'unidad' : 'unidades'} del inventario. Esto no se puede deshacer.\n\n¿Completar la orden?`)) { await load(); return; }
    }
    try { const r = await fetch('/api/orders', { method: 'PUT', headers, body: JSON.stringify({ id: order.id, status }) }); const data = await r.json().catch(() => ({})); if (!r.ok) throw new Error(data.message || 'No se pudo actualizar el estado.'); await load(); onInventoryChanged?.(); } catch (e) { showToast(e.message); } };

  if (editing && form) { const total = form.products.reduce((s, p) => s + Number(p.quantity || 0) * Number(p.unitPrice || 0), 0); return <div><div className="panel-head"><div><span className="section-kicker">ÓRDENES</span><h2>{editing === 'new' ? 'Nueva orden' : 'Editar orden'}</h2></div><button className="icon-btn" aria-label="Cerrar" onClick={() => { setEditing(null); setForm(null); }}>✕</button></div><SelectorDeCliente adminToken={adminToken} showToast={showToast} clienteId={form.clienteId} mapear={datosParaOrden} onElegir={(datos) => setForm({ ...form, ...datos })} /><div className="form-grid"><label htmlFor={`${uid}-customer`}>Cliente<input id={`${uid}-customer`} value={form.customerName} onChange={(e) => setForm({ ...form, customerName: e.target.value })} /></label><label htmlFor={`${uid}-phone`}>WhatsApp<input id={`${uid}-phone`} value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} inputMode="tel" /></label><label htmlFor={`${uid}-status`}>Estado<select id={`${uid}-status`} value={form.status} onChange={(e) => setForm({ ...form, status: e.target.value })}>{Object.entries(STATUS).map(([v, label]) => <option key={v} value={v}>{label}</option>)}</select></label><label htmlFor={`${uid}-notes`}>Notas<textarea id={`${uid}-notes`} rows={3} value={form.notes} onChange={(e) => setForm({ ...form, notes: e.target.value })} /></label></div><h3 className="subsection-title">Productos</h3><ProductRows products={form.products} catalog={catalog} onChange={(products) => setForm({ ...form, products })} onRemove={(index) => setForm({ ...form, products: form.products.filter((_, i) => i !== index) })} /><div className="cart-total-row order-total"><span>Total</span><strong className="mono">{money(total)}</strong></div><h3 className="subsection-title">Pago</h3><PagoForm pago={form.pago || {}} setPago={(pago) => setForm({ ...form, pago })} settings={settings || {}} adminToken={adminToken} showToast={showToast} /><div className="form-actions"><button className="btn-secondary" onClick={() => { setEditing(null); setForm(null); }}>Cancelar</button><button className="btn-primary" onClick={save}>Guardar orden</button></div></div>; }

  return <div className="orders-panel"><div className="panel-head"><div><span className="section-kicker">GESTIÓN</span><h2>Órdenes</h2><p className="admin-subtitle">Gestiona pedidos recibidos y órdenes creadas manualmente.</p></div><button className="btn-primary" onClick={startNew}>+ Nueva orden</button></div>
    <div className="orders-stats"><div className="stat-card"><span>Órdenes hoy</span><strong>{todayOrders.length}</strong></div><div className="stat-card"><span>Ingresos hoy</span><strong>{money(revenueToday)}</strong></div><div className="stat-card"><span>Pendientes</span><strong>{pending}</strong></div><div className="stat-card"><span>Total órdenes</span><strong>{orders.length}</strong></div></div>
    <div className="orders-toolbar"><div className="orders-search"><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><circle cx="11" cy="11" r="7"/><path d="m20 20-4-4"/></svg><input value={search} onChange={(e) => setSearch(e.target.value)} aria-label="Buscar órdenes" placeholder="Buscar por cliente, teléfono, orden o producto…"/><button type="button" className="search-clear" aria-label="Limpiar búsqueda" onClick={() => setSearch('')} style={{ visibility: search ? 'visible' : 'hidden' }}>✕</button></div><select className="order-filter" aria-label="Filtrar por estado" value={filter} onChange={(e) => setFilter(e.target.value)}><option value="all">Todos los estados</option>{Object.entries(STATUS).map(([v, label]) => <option key={v} value={v}>{label}</option>)}</select><button className="btn-secondary refresh-btn" onClick={refrescar}><IconoRefrescar size={14} /> Actualizar</button></div>
    {loadError ? <div className="orders-error"><div className="error-icon">!</div><h3>Órdenes no disponibles</h3><p>{loadError}</p><button className="btn-secondary" onClick={refrescar}>Reintentar</button></div> : loading ? <div className="empty-state" style={{ padding: 30 }}><p>Cargando órdenes…</p></div> : visible.length === 0 ? <div className="empty-state orders-empty"><div className="glyph"><IconoCaja size={34} /></div><h3>{search ? 'No encontramos resultados' : 'No hay órdenes'}</h3><p>{search ? 'Prueba con otro término de búsqueda.' : 'Las nuevas órdenes aparecerán aquí.'}</p></div> : <div className="orders-table-wrap"><table className="orders-table"><thead><tr>{['Orden','Cliente','Productos','Total','Estado','Fecha',''].map((h) => <th key={h}>{h}</th>)}</tr></thead><tbody>{visible.map((order) => <tr key={order.id} data-orden={order.id} className={order.id === destacada ? 'orden-destacada' : undefined}><td className="mono order-id">#{order.id.slice(-8)}</td><td><strong>{order.customerName}</strong><small>{order.phone}</small>{order.delivery && order.delivery.modo === 'retiro' && <small className="order-entrega">Retiro en tienda</small>}{order.delivery && order.delivery.modo === 'domicilio' && <small className="order-entrega">{order.delivery.zonaNombre}: {order.delivery.direccion}</small>}</td><td className="order-products-cell">{(order.products || []).map((p) => `${p.name}${p.variantLabel ? ` (${p.variantLabel})` : ''} ×${p.quantity}`).join(', ')}</td><td className="mono"><strong>{money(order.total)}</strong>{Number(order.shipping) > 0 && <small className="order-envio">envío {money(order.shipping)}</small>}{Number(order.discount) > 0 && <small className="order-envio">{order.coupon ? order.coupon.codigo : 'descuento'} −{money(order.discount)}</small>}{resumenDePago(order) && <small className="order-pago">{resumenDePago(order)}</small>}</td><td><select className={`status-select status-${order.status}`} aria-label={`Estado de la orden ${order.id.slice(-8)}`} value={order.status} onChange={(e) => quickStatus(order, e.target.value)}>{Object.entries(STATUS).map(([v, label]) => <option key={v} value={v}>{label}</option>)}</select></td><td className="order-date">{new Date(order.createdAt).toLocaleString('es-DO')}</td><td className="order-actions">{order.facturaId ? <span className="cot-convertida" title="Ya tiene factura">Facturada</span> : <button className="btn-secondary" title="Emitir la factura de esta orden" onClick={() => facturar(order)}><IconoDocumento size={14} /> Facturar</button>}<button className="btn-secondary" onClick={() => startEdit(order)}>Editar</button><button className="icon-btn danger-icon" onClick={() => remove(order.id)} title="Eliminar" aria-label={`Eliminar la orden ${order.id.slice(-8)}`}><svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true"><path d="M3 6h18M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2m3 0-1 14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2L4 6" /></svg></button></td></tr>)}</tbody></table></div>}
  </div>;
}
