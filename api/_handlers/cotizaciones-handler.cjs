// La ruta de las cotizaciones. No tiene archivo propio en api/: el plan de Vercel de esta
// tienda permite 12 funciones y ya hay 12, asi que cuelga de /api/orders?recurso=cotizaciones.
// Despliegues enteros han fallado en silencio por pasarse de ese tope.
//
// Todo lo de aqui es del dueño: no hay una sola operacion publica. Las ordenes si tienen una
// —el cliente crea la suya al pedir por WhatsApp—, y por eso el reparto de orders-handler
// comprueba el token ANTES de mirar que se pide.

const { kvGet, kvSet } = require('../_lib/kv.cjs');
const { COTIZACIONES_KEY, MAX_GUARDADAS, crearCotizacion, actualizarCotizacion, lineasParaOrden, numeroDeCotizacion } = require('../_lib/cotizaciones.cjs');
const { buildAdminItems, money, reservasDeOrdenes } = require('../_lib/orders-logic.cjs');

const ORDERS_KEY = 'synaptic_orders';
const RESERVED_KEY = 'synaptic_reservas';
const CATALOG_KEY = 'synaptic_catalog';

// Convertir una cotizacion aceptada en orden.
//
// Se hace AQUI y no en el panel con dos llamadas seguidas. Con dos llamadas, si la segunda
// falla —se corta la conexion, caduca el token— queda una orden creada y una cotizacion que no
// sabe que ya se convirtio: a la siguiente pulsacion se crea una orden duplicada, y las ordenes
// duplicadas se descubren cuando ya se envio el pedido dos veces.
//
// El enlace es de ida y vuelta: la cotizacion guarda `ordenId` y la orden guarda de que
// cotizacion salio. Con eso, una segunda conversion se rechaza en vez de duplicar.
async function convertirEnOrden(res, lista, indice) {
  const cotizacion = lista[indice];
  if (cotizacion.ordenId) {
    return res.status(409).json({ error: 'YA_CONVERTIDA', message: 'Esta cotización ya se convirtió en una orden.' });
  }
  if (!(cotizacion.lineas || []).length) {
    return res.status(400).json({ error: 'LINEAS_REQUERIDAS', message: 'La cotización no tiene renglones.' });
  }

  const catalogo = (await kvGet(CATALOG_KEY)) || { products: [], settings: {} };
  const items = buildAdminItems(lineasParaOrden(cotizacion), catalogo);
  const subtotal = money(items.reduce((s, i) => s + i.subtotal, 0));
  const ahora = new Date().toISOString();
  const orden = {
    id: `ord_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
    customerName: cotizacion.cliente,
    phone: String(cotizacion.clienteTelefono || '').replace(/\D/g, '').slice(0, 20),
    products: items,
    subtotal,
    shipping: 0,
    discount: 0,
    coupon: null,
    delivery: { modo: 'coordinado', zonaId: null, zonaNombre: '', direccion: cotizacion.clienteDireccion || '', costo: 0 },
    total: subtotal,
    status: 'pending',
    paymentStatus: 'pending',
    shippingStatus: 'pending',
    // Queda escrito de donde vino, para que al mirar la orden dentro de seis meses se sepa.
    notes: `Creada desde la cotización ${numeroDeCotizacion(cotizacion)}`,
    cotizacionId: cotizacion.id,
    source: 'cotizacion',
    inventoryDeducted: false,
    createdAt: ahora,
    updatedAt: ahora,
  };

  const ordenes = (await kvGet(ORDERS_KEY)) || [];
  ordenes.unshift(orden);
  const guardadas = ordenes.slice(0, 1000);
  await kvSet(ORDERS_KEY, guardadas);
  await kvSet(RESERVED_KEY, reservasDeOrdenes(guardadas));

  // La cotizacion se marca DESPUES de que la orden este guardada. Al reves, un fallo al guardar
  // la orden dejaria una cotizacion marcada como convertida sin orden ninguna detras.
  lista[indice] = { ...cotizacion, ordenId: orden.id, estado: 'aceptada', updatedAt: ahora };
  await kvSet(COTIZACIONES_KEY, lista);
  return res.status(201).json({ ok: true, orden, cotizacion: lista[indice] });
}

const texto = (v, max) => String(v == null ? '' : v).trim().slice(0, max);

module.exports = async function cotizaciones(req, res, body) {
  const lista = (await kvGet(COTIZACIONES_KEY)) || [];

  if (req.method === 'GET') return res.status(200).json({ cotizaciones: lista });

  if (req.method === 'POST' && body && body.accion === 'convertir') {
    const idCot = texto(body.id, 100);
    const i = lista.findIndex((c) => c.id === idCot);
    if (i < 0) return res.status(404).json({ error: 'COTIZACION_NO_ENCONTRADA', message: 'Esa cotización ya no está en la lista.' });
    return convertirEnOrden(res, lista, i);
  }

  if (req.method === 'POST') {
    const cotizacion = crearCotizacion(body, lista);
    if (!cotizacion.cliente) return res.status(400).json({ error: 'CLIENTE_REQUERIDO', message: 'Escribe a quién va dirigida la cotización.' });
    if (!cotizacion.lineas.length) return res.status(400).json({ error: 'LINEAS_REQUERIDAS', message: 'Agrega al menos un renglón con descripción.' });
    lista.unshift(cotizacion);
    await kvSet(COTIZACIONES_KEY, lista.slice(0, MAX_GUARDADAS));
    return res.status(201).json({ ok: true, cotizacion });
  }

  const id = texto(body.id, 100);
  if (!id) return res.status(400).json({ error: 'ID_REQUERIDO' });
  const indice = lista.findIndex((c) => c.id === id);
  if (indice < 0) return res.status(404).json({ error: 'COTIZACION_NO_ENCONTRADA', message: 'Esa cotización ya no está en la lista.' });

  if (req.method === 'DELETE') {
    lista.splice(indice, 1);
    await kvSet(COTIZACIONES_KEY, lista);
    return res.status(200).json({ ok: true });
  }

  if (req.method === 'PUT') {
    const cotizacion = actualizarCotizacion(lista[indice], body, lista);
    if (!cotizacion.cliente) return res.status(400).json({ error: 'CLIENTE_REQUERIDO', message: 'Escribe a quién va dirigida la cotización.' });
    if (!cotizacion.lineas.length) return res.status(400).json({ error: 'LINEAS_REQUERIDAS', message: 'Agrega al menos un renglón con descripción.' });
    lista[indice] = cotizacion;
    await kvSet(COTIZACIONES_KEY, lista);
    return res.status(200).json({ ok: true, cotizacion });
  }

  return res.status(405).json({ error: 'METHOD_NOT_ALLOWED' });
};
