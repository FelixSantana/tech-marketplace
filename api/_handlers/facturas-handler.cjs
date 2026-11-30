// La ruta de las facturas. Como las cotizaciones, no tiene archivo propio en api/: cuelga de
// /api/orders?recurso=facturas. El plan de Vercel permite 12 funciones y ya se ha llegado al
// tope dos veces; dejar hueco libre es parte del diseño.
//
// Todo lo de aquí es del dueño: no hay una sola operación pública. El reparto de orders-handler
// comprueba el token antes de mirar qué se pide.

const { kvGet, kvSet } = require('../_lib/kv.cjs');
const { FACTURAS_KEY, MAX_GUARDADAS, crearFactura, actualizarFactura, desdeOrden, desdeCotizacion } = require('../_lib/facturas.cjs');

const ORDERS_KEY = 'synaptic_orders';
const COTIZACIONES_KEY = 'synaptic_cotizaciones';
const CATALOG_KEY = 'synaptic_catalog';

const texto = (v, max) => String(v == null ? '' : v).trim().slice(0, max);

const sinCliente = (res) => res.status(400).json({ error: 'CLIENTE_REQUERIDO', message: 'La factura necesita un cliente.' });
const sinLineas = (res) => res.status(400).json({ error: 'LINEAS_REQUERIDAS', message: 'La factura necesita al menos un renglón.' });

// Facturar una orden o una cotización.
//
// Se hace en el SERVIDOR y en una sola llamada, por lo mismo que la conversión de cotización a
// orden: con dos llamadas, un fallo en la segunda deja una factura creada y un origen que no
// sabe que ya se facturó, y la siguiente pulsación emite una factura duplicada. Dos facturas
// por la misma venta es un problema de contabilidad, no un detalle.
//
// El enlace es de ida y vuelta: la factura guarda de dónde salió y el origen guarda su
// facturaId, así que un segundo intento se rechaza en vez de duplicar.
async function facturarOrigen(res, lista, { clave, id, construir, etiqueta }) {
  const origenes = (await kvGet(clave)) || [];
  const indice = origenes.findIndex((o) => o.id === id);
  if (indice < 0) return res.status(404).json({ error: 'ORIGEN_NO_ENCONTRADO', message: `Ese ${etiqueta} ya no está en la lista.` });

  const origen = origenes[indice];
  if (origen.facturaId) return res.status(409).json({ error: 'YA_FACTURADA', message: `Ese ${etiqueta} ya tiene una factura.` });

  const cuerpo = await construir(origen);
  const factura = crearFactura(cuerpo, lista, clave === ORDERS_KEY ? { ordenId: origen.id } : { cotizacionId: origen.id });
  if (!factura.cliente) return sinCliente(res);
  if (!factura.lineas.length) return sinLineas(res);

  lista.unshift(factura);
  await kvSet(FACTURAS_KEY, lista.slice(0, MAX_GUARDADAS));

  // El origen se marca DESPUÉS de guardar la factura. Al revés, un fallo al guardarla dejaría
  // una orden marcada como facturada sin factura ninguna detrás.
  origenes[indice] = { ...origen, facturaId: factura.id, updatedAt: new Date().toISOString() };
  await kvSet(clave, origenes);
  return res.status(201).json({ ok: true, factura });
}

module.exports = async function facturas(req, res, body) {
  const lista = (await kvGet(FACTURAS_KEY)) || [];

  if (req.method === 'GET') return res.status(200).json({ facturas: lista });

  if (req.method === 'POST' && body && body.accion === 'desde-orden') {
    return facturarOrigen(res, lista, {
      clave: ORDERS_KEY,
      id: texto(body.id, 100),
      etiqueta: 'pedido',
      construir: async (orden) => {
        const catalogo = (await kvGet(CATALOG_KEY)) || {};
        return desdeOrden(orden, (catalogo.settings || {}).cotizacion || {});
      },
    });
  }

  if (req.method === 'POST' && body && body.accion === 'desde-cotizacion') {
    return facturarOrigen(res, lista, {
      clave: COTIZACIONES_KEY,
      id: texto(body.id, 100),
      etiqueta: 'presupuesto',
      construir: async (cotizacion) => desdeCotizacion(cotizacion),
    });
  }

  if (req.method === 'POST') {
    const factura = crearFactura(body, lista, null);
    if (!factura.cliente) return sinCliente(res);
    if (!factura.lineas.length) return sinLineas(res);
    lista.unshift(factura);
    await kvSet(FACTURAS_KEY, lista.slice(0, MAX_GUARDADAS));
    return res.status(201).json({ ok: true, factura });
  }

  const id = texto(body.id, 100);
  if (!id) return res.status(400).json({ error: 'ID_REQUERIDO' });
  const indice = lista.findIndex((f) => f.id === id);
  if (indice < 0) return res.status(404).json({ error: 'FACTURA_NO_ENCONTRADA', message: 'Esa factura ya no está en la lista.' });

  if (req.method === 'DELETE') {
    lista.splice(indice, 1);
    await kvSet(FACTURAS_KEY, lista);
    return res.status(200).json({ ok: true });
  }

  if (req.method === 'PUT') {
    const factura = actualizarFactura(lista[indice], body);
    if (!factura.cliente) return sinCliente(res);
    if (!factura.lineas.length) return sinLineas(res);
    lista[indice] = factura;
    await kvSet(FACTURAS_KEY, lista);
    return res.status(200).json({ ok: true, factura });
  }

  return res.status(405).json({ error: 'METHOD_NOT_ALLOWED' });
};
