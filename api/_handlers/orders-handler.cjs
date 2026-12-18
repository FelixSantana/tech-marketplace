const { kvGet, kvSet, kvSetEx, kvConfigured } = require('../_lib/kv.cjs');
const { cleanText, money, buildPublicItems, buildAdminItems, applyInventoryDeduction, reservasDeOrdenes } = require('../_lib/orders-logic.cjs');
const { bumpVersion } = require('../_lib/catalog-logic.cjs');
const { resolverEntrega } = require('../_lib/envio.cjs');
const { limpiarPago } = require('../_lib/pago.cjs');
const { resolverCupon, usosDeCupones } = require('../_lib/cupones.cjs');
const { vacio: metricasVacias, registrarEvento } = require('../_lib/metricas.cjs');
const { SUBS_KEY, configuracion: configPush, avisoDePedido, avisoDeSolicitud } = require('../_lib/push.cjs');
const { AUTH_KEY, verifyToken, extractBearer } = require('../_lib/auth.cjs');
const { ORDERS_KEY, RESERVED_KEY, METRICAS_KEY, CATALOG_KEY, claveDePedidos } = require('../_lib/claves.cjs');
// Resumen de unidades apartadas por pedidos vigentes. Se guarda aparte para que la tienda lo
// lea sin traerse las mil ordenes en cada visita.
const RATE_LIMIT = 8;
const RATE_WINDOW_SECONDS = 60;
function parseBody(req) { if (!req.body) return {}; if (typeof req.body === 'object') return req.body; try { return JSON.parse(req.body); } catch { return {}; } }
async function requireAdmin(req) { const admin = await kvGet(AUTH_KEY); if (!admin) return { ok: false, status: 503, error: 'ADMIN_NOT_CONFIGURED' }; const token = extractBearer(req); if (!token || !verifyToken(token, admin.secret)) return { ok: false, status: 401, error: 'UNAUTHORIZED' }; return { ok: true }; }
function clientIp(req) { const forwarded = req.headers?.['x-forwarded-for'] || req.headers?.['X-Forwarded-For'] || ''; return String(forwarded).split(',')[0].trim() || req.socket?.remoteAddress || 'unknown'; }
async function rateLimitPublic(req) { const bucket = Math.floor(Date.now() / (RATE_WINDOW_SECONDS * 1000)); const key = claveDePedidos(clientIp(req), bucket); const current = await kvGet(key); const count = Number(current?.count || 0) + 1; if (count > RATE_LIMIT) return false; await kvSetEx(key, { count }, RATE_WINDOW_SECONDS + 10); return true; }
function cleanPhone(value) { return String(value || '').replace(/\D/g, '').slice(0, 20); }
async function getCatalog() { return (await kvGet(CATALOG_KEY)) || { products: [], settings: {} }; }
function makeOrder(body, items, source, entrega, cupon) { const subtotal = money(items.reduce((sum, item) => sum + item.subtotal, 0)); const envio = money(entrega && entrega.costo); const descuento = money(cupon && cupon.descuento); const total = money(Math.max(0, subtotal - descuento) + envio); const now = new Date().toISOString(); return { id: `ord_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`, customerName: cleanText(body.customerName || body.name, 120), phone: cleanPhone(body.phone || body.customerPhone), products: items, subtotal, shipping: envio, discount: descuento, coupon: cupon || null, delivery: entrega || { modo: 'coordinado', zonaId: null, zonaNombre: '', direccion: '', costo: 0 }, total, status: 'pending', paymentStatus: 'pending', shippingStatus: 'pending', notes: cleanText(body.notes, 1000), source, inventoryDeducted: false, clienteId: cleanText(body.clienteId, 60), createdAt: now, updatedAt: now }; }

// Dar de alta en la agenda al cliente que acaba de pedir.
//
// Va en su propio try y DESPUÉS de que el pedido esté construido, nunca antes: el pedido es lo
// único que esta tienda no se puede permitir perder, así que si la agenda falla —Redis lento, la
// lista a tope, lo que sea— se pierde el alta del cliente y el pedido sigue adelante. Por eso
// tampoco se lanza nada desde aquí: se devuelve el id o una cadena vacía.
//
// El módulo se carga aquí dentro, igual que los de cotizaciones y facturas: cargado arriba,
// cualquier problema suyo revienta este archivo entero y con él la creación de pedidos.
async function registrarCliente(order) {
  try {
    const { CLIENTES_KEY: CK, registrarDePedido } = require('../_lib/clientes.cjs');
    const lista = (await kvGet(CK)) || [];
    const { lista: nueva, cliente } = registrarDePedido(lista, {
      nombre: order.customerName,
      telefono: order.phone,
      direccion: (order.delivery && order.delivery.direccion) || '',
    });
    if (nueva !== lista) await kvSet(CK, nueva);
    return cliente ? cliente.id : '';
  } catch (e) { console.error('alta de cliente desde pedido', e); return ''; }
}
// Una solicitud de cotizacion hecha desde la tienda: /api/orders?recurso=solicitud.
//
// POR QUE VIVE AQUI Y NO EN cotizaciones-handler.cjs. Ese archivo no tiene ni una operacion
// publica, y su reparto se hace DESPUES de comprobar el token justamente para que no pueda
// tenerla. Colar aqui dentro la primera via abierta de las cotizaciones habria convertido esa
// garantia en una cuestion de leerse bien el archivo. Esta es publica, asi que vive al lado de
// la otra cosa publica que hace esta funcion, antes del control de token y con su mismo freno
// por IP.
//
// Lo que crea NO es una orden: no aparta inventario, no descuenta stock y no tiene precio. Es
// una cotizacion en estado "solicitada" que el dueño termina de rellenar.
async function crearSolicitud(req, res, body) {
  const { COTIZACIONES_KEY, MAX_GUARDADAS, crearCotizacion } = require('../_lib/cotizaciones.cjs');
  const { faltaEnSolicitud, limpiarSolicitud, cotizacionDeSolicitud, clienteDeSolicitud } = require('../_lib/solicitud.cjs');

  const falta = faltaEnSolicitud(body);
  if (falta) return res.status(400).json({ error: 'SOLICITUD_INCOMPLETA', campo: falta.campo, message: falta.mensaje });

  const solicitud = limpiarSolicitud(body);
  // El alta en la agenda va antes de crear el papel, para que la cotizacion nazca ya apuntando
  // a su ficha de cliente. Si falla, se sigue igual: el clienteId queda vacio y la solicitud se
  // guarda de todos modos. Perder el alta se arregla despues; perder la solicitud, no.
  let clienteId = '';
  try {
    const { CLIENTES_KEY: CK, registrarDePedido } = require('../_lib/clientes.cjs');
    const lista = (await kvGet(CK)) || [];
    const { lista: nueva, cliente } = registrarDePedido(lista, clienteDeSolicitud(solicitud));
    if (nueva !== lista) await kvSet(CK, nueva);
    clienteId = cliente ? cliente.id : '';
  } catch (e) { console.error('alta de cliente desde solicitud', e); }

  const lista = (await kvGet(COTIZACIONES_KEY)) || [];
  const cotizacion = crearCotizacion({ ...cotizacionDeSolicitud(solicitud), clienteId }, lista);
  lista.unshift(cotizacion);
  await kvSet(COTIZACIONES_KEY, lista.slice(0, MAX_GUARDADAS));

  try { await avisarDeLaSolicitud({ ...solicitud, id: cotizacion.id }, req); }
  catch (e) { console.error('aviso de solicitud', e); }

  // Al visitante se le devuelve lo justo para confirmarle que llego: ni la cotizacion entera,
  // que lleva datos internos, ni su identificador, que no le sirve de nada y es una puerta.
  return res.status(201).json({ ok: true });
}

async function avisarDeLaSolicitud(solicitud, req) {
  const cfg = configPush(process.env);
  if (!cfg.listo) return;
  const subs = (await kvGet(SUBS_KEY)) || [];
  if (!subs.length) return;
  const { enviarATodos, sujeto } = require('../_lib/push-envio.cjs');
  const catalog = await getCatalog();
  const { muertas } = await enviarATodos(subs, avisoDeSolicitud(solicitud, catalog.settings || {}), cfg, sujeto(cfg, req));
  if (muertas.length) await kvSet(SUBS_KEY, subs.filter((s) => !muertas.includes(s.endpoint)));
}

// Avisar al telefono del dueño. Va al final y en su propio try a proposito: el pedido ya esta
// guardado y confirmado al cliente, asi que un fallo del servicio de push —o unas claves sin
// configurar— no puede devolver un error por algo que SI salio bien.
async function avisarDelPedido(order, catalog, req) {
  const cfg = configPush(process.env);
  if (!cfg.listo) return;
  // El modulo de envio se carga AQUI y no arriba. Cargado arriba, cualquier problema suyo
  // —una dependencia que el servidor no sabe cargar, por ejemplo— revienta el archivo entero
  // y con el la creacion de pedidos, que es lo unico que esta tienda no se puede permitir
  // perder. Ya paso: web-push publico una version que solo funciona como modulo ESM y el
  // require de arriba tumbo /api/orders en produccion. Aqui dentro, lo peor que puede pasar
  // es que no salga el aviso.
  const { enviarATodos, sujeto } = require('../_lib/push-envio.cjs');
  const subs = (await kvGet(SUBS_KEY)) || [];
  if (!subs.length) return;
  const { muertas } = await enviarATodos(subs, avisoDePedido(order, catalog.settings || {}), cfg, sujeto(cfg, req));
  if (muertas.length) await kvSet(SUBS_KEY, subs.filter((s) => !muertas.includes(s.endpoint)));
}
module.exports = async function handler(req, res) {
  res.setHeader('Access-Control-Allow-Origin', '*'); res.setHeader('Access-Control-Allow-Methods', 'GET,POST,PUT,DELETE,OPTIONS'); res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');
  if (req.method === 'OPTIONS') return res.status(200).end(); if (!kvConfigured()) return res.status(503).json({ error: 'DB_NOT_CONNECTED' });
  try {
    const body = parseBody(req);
    // Las cotizaciones cuelgan de esta misma funcion porque el plan de Vercel de esta tienda
    // permite 12 y ya hay 12. Se reparten ANTES de la via publica de pedidos y solo despues de
    // comprobar el token: aqui no hay ninguna operacion que pueda hacer un visitante, y dejar
    // que un POST con source=whatsapp_checkout se colara por este camino abriria justo eso.
    const recurso = (req.query && req.query.recurso) || '';
    const esCotizacion = recurso === 'cotizaciones';
    const esFactura = recurso === 'facturas';
    const esCliente = recurso === 'clientes';
    // La via publica de las solicitudes de cotizacion. Va ANTES del control de token, como la
    // creacion de pedidos, y con el mismo freno por IP: las dos son puertas abiertas a la
    // calle. Su modulo se carga dentro de crearSolicitud y no arriba, por lo mismo que el de
    // las cotizaciones y el de push: un problema suyo no puede tumbar este archivo y con el la
    // creacion de pedidos, que es lo unico que esta tienda no se puede permitir perder.
    const esSolicitud = recurso === 'solicitud';
    if (esSolicitud) {
      if (req.method !== 'POST') return res.status(405).json({ error: 'METHOD_NOT_ALLOWED' });
      if (!(await rateLimitPublic(req))) return res.status(429).json({ error: 'RATE_LIMIT', message: 'Demasiadas solicitudes. Intenta nuevamente en un minuto.' });
      try { return await crearSolicitud(req, res, body); }
      catch (e) { console.error('solicitud de cotizacion', e); return res.status(500).json({ error: 'SERVER_ERROR', message: 'No se pudo enviar la solicitud. Intenta de nuevo.' }); }
    }
    // `esSolicitud` entra tambien en esta lista aunque arriba ya se haya respondido: si alguien
    // mueve el bloque de sitio, un POST con source=whatsapp_checkout y recurso=solicitud no
    // puede acabar creando una orden de verdad por el camino de al lado.
    const isPublicCreate = !esCotizacion && !esFactura && !esCliente && !esSolicitud && req.method === 'POST' && body.source === 'whatsapp_checkout';
    if (isPublicCreate) { if (!(await rateLimitPublic(req))) return res.status(429).json({ error: 'RATE_LIMIT', message: 'Demasiados pedidos. Intenta nuevamente en un minuto.' }); const customerName = cleanText(body.customerName || body.name, 120); const phone = cleanPhone(body.phone || body.customerPhone); if (customerName.length < 2 || phone.length < 8) return res.status(400).json({ error: 'INVALID_CUSTOMER', message: 'Nombre y WhatsApp son obligatorios.' }); const catalog = await getCatalog(); const orders = (await kvGet(ORDERS_KEY)) || []; const items = buildPublicItems(body.products, catalog, reservasDeOrdenes(orders)); const subtotal = items.reduce((sum, it) => sum + it.subtotal, 0); const entrega = resolverEntrega(catalog.settings, body, subtotal); const cupon = resolverCupon(catalog.settings, body.cupon, subtotal); const order = makeOrder({ ...body, customerName, phone }, items, 'whatsapp_checkout', entrega, cupon); order.clienteId = await registrarCliente(order); orders.unshift(order); const guardadas = orders.slice(0, 1000); await kvSet(ORDERS_KEY, guardadas); await kvSet(RESERVED_KEY, reservasDeOrdenes(guardadas)); try { await kvSet(METRICAS_KEY, registrarEvento((await kvGet(METRICAS_KEY)) || metricasVacias(), 'pedido')); } catch (e) { console.error('metricas pedido', e); } try { await avisarDelPedido(order, catalog, req); } catch (e) { console.error('aviso de pedido', e); } return res.status(201).json({ ok: true, order: { id: order.id, total: order.total, status: order.status } }); }
    const auth = await requireAdmin(req); if (!auth.ok) return res.status(auth.status).json({ error: auth.error });
    // El modulo de cotizaciones se carga AQUI y no arriba, por la misma razon que push-envio:
    // cargado arriba, cualquier problema suyo revienta este archivo entero y con el la creacion
    // de pedidos, que es lo unico que esta tienda no se puede permitir perder. Ya paso una vez.
    // Su propio try ademas evita que un fallo suyo salga con el mensaje de las ordenes.
    if (esCotizacion) {
      try { return await require('./cotizaciones-handler.cjs')(req, res, body); }
      catch (e) { console.error('cotizaciones error', e); return res.status(500).json({ error: 'SERVER_ERROR', message: 'No se pudo procesar la cotización.' }); }
    }
    if (esFactura) {
      try { return await require('./facturas-handler.cjs')(req, res, body); }
      catch (e) { console.error('facturas error', e); return res.status(500).json({ error: 'SERVER_ERROR', message: 'No se pudo procesar la factura.' }); }
    }
    // Los clientes, por lo mismo y con el mismo cuidado: es una agenda, y que se caiga no puede
    // llevarse por delante la creacion de pedidos.
    if (esCliente) {
      try { return await require('./clientes-handler.cjs')(req, res, body); }
      catch (e) { console.error('clientes error', e); return res.status(500).json({ error: 'SERVER_ERROR', message: 'No se pudo procesar el cliente.' }); }
    }
    const orders = (await kvGet(ORDERS_KEY)) || [];
    // El panel de Ajustes solo quiere saber cuanto se uso cada cupon: se le manda el conteo, no
    // las mil ordenes enteras.
    if (req.method === 'GET' && req.query && req.query.cupones) return res.status(200).json({ cupones: usosDeCupones(orders) });
    if (req.method === 'GET') return res.status(200).json({ orders });
    if (req.method === 'POST') { const catalog = await getCatalog(); const items = buildAdminItems(body.products, catalog); const customerName = cleanText(body.customerName || body.name, 120); const phone = cleanPhone(body.phone || body.customerPhone); if (customerName.length < 2) return res.status(400).json({ error: 'INVALID_CUSTOMER' }); const order = makeOrder({ ...body, customerName, phone }, items, 'manual'); order.pago = limpiarPago(body.pago);
      // Una orden escrita a mano también da de alta a su cliente, salvo que ya se haya elegido
      // uno de la agenda en el panel: entonces el id viene en el cuerpo y no hay nada que crear.
      if (!order.clienteId) order.clienteId = await registrarCliente(order);
      orders.unshift(order); const guardadas = orders.slice(0, 1000); await kvSet(ORDERS_KEY, guardadas); await kvSet(RESERVED_KEY, reservasDeOrdenes(guardadas)); return res.status(201).json({ ok: true, order }); }
    const id = cleanText(body.id, 100); if (!id) return res.status(400).json({ error: 'ORDER_ID_REQUIRED' }); const index = orders.findIndex((o) => o.id === id); if (index < 0) return res.status(404).json({ error: 'ORDER_NOT_FOUND' });
    if (req.method === 'DELETE') { orders.splice(index, 1); await kvSet(ORDERS_KEY, orders); await kvSet(RESERVED_KEY, reservasDeOrdenes(orders)); return res.status(200).json({ ok: true }); }
    if (req.method === 'PUT') {
      const catalog = await getCatalog(); const current = orders[index]; const next = { ...current };
      if (body.customerName !== undefined) next.customerName = cleanText(body.customerName, 120);
      if (body.phone !== undefined) next.phone = cleanPhone(body.phone);
      if (body.notes !== undefined) next.notes = cleanText(body.notes, 1000);
      // De qué ficha de la agenda salieron estos datos. Se puede cambiar al editar —un pedido
      // que llegó como "juan" y resulta ser de la ferretería— y se puede vaciar.
      if (body.clienteId !== undefined) next.clienteId = cleanText(body.clienteId, 60);
      // El pago lo valida el servidor, no el panel: cualquiera con el token puede mandar un
      // PUT a mano, y lo que no puede entrar aqui es una captura incrustada —ver pago.cjs.
      if (body.pago !== undefined) next.pago = limpiarPago(body.pago);
      if (body.status !== undefined && ['pending', 'paid', 'shipped', 'completed', 'cancelled'].includes(body.status)) next.status = body.status;
      if (body.paymentStatus !== undefined && ['pending', 'paid', 'refunded'].includes(body.paymentStatus)) next.paymentStatus = body.paymentStatus;
      if (body.shippingStatus !== undefined && ['pending', 'shipped', 'delivered', 'cancelled'].includes(body.shippingStatus)) next.shippingStatus = body.shippingStatus;
      if (Array.isArray(body.products)) { if (current.inventoryDeducted) throw new Error('COMPLETED_ORDER_PRODUCTS_LOCKED'); next.products = buildAdminItems(body.products, catalog); }
      next.subtotal = money(next.products.reduce((sum, item) => sum + item.subtotal, 0)); next.total = money(Math.max(0, next.subtotal - money(next.discount)) + money(next.shipping));
      const isCompleting = current.status !== 'completed' && next.status === 'completed';
      if (isCompleting && !current.inventoryDeducted) { const updatedCatalog = applyInventoryDeduction(catalog, next); await kvSet(CATALOG_KEY, bumpVersion(updatedCatalog)); next.inventoryDeducted = true; next.inventoryDeductedAt = new Date().toISOString(); }
      next.updatedAt = new Date().toISOString(); orders[index] = next; await kvSet(ORDERS_KEY, orders); await kvSet(RESERVED_KEY, reservasDeOrdenes(orders)); return res.status(200).json({ ok: true, order: next });
    }
    return res.status(405).json({ error: 'METHOD_NOT_ALLOWED' });
  } catch (e) { const messages = { ORDER_PRODUCTS_REQUIRED: 'Agrega al menos un producto.',
      DELIVERY_MODE_REQUIRED: 'Elige si quieres entrega a domicilio o retiro en tienda.',
      PICKUP_NOT_AVAILABLE: 'La tienda no ofrece retiro en tienda en este momento.',
      NO_ZONES_CONFIGURED: 'La tienda todavía no configuró las zonas de envío.',
      INVALID_ZONE: 'Elige una zona de envío válida.',
      ADDRESS_REQUIRED: 'Escribe la dirección de entrega con calle y número.',
      BELOW_MIN_ORDER: 'El pedido no alcanza el mínimo que pide la tienda.',
      COUPON_NOT_FOUND: 'Ese código de descuento no existe.',
      COUPON_INACTIVE: 'Ese código ya no está activo.',
      COUPON_EXPIRED: 'Ese código ya venció.',
      COUPON_BELOW_MIN: 'Tu pedido no alcanza el mínimo que pide ese código.', INVALID_PRODUCT: 'Uno de los productos ya no existe en el catálogo.', PRECIO_NO_DISPONIBLE: 'Uno de los productos todavía no tiene precio. Escríbenos por WhatsApp para cotizarlo.', INSUFFICIENT_STOCK: 'La cantidad solicitada supera el stock disponible.', TOPE_POR_ENCARGO: 'Ese producto va por encargo y el máximo por pedido son 20 unidades. Escríbenos por WhatsApp para una cantidad mayor.', VARIANT_REQUIRED: 'Elige una opción del producto antes de continuar.', INVALID_VARIANT: 'La opción elegida ya no está disponible en ese producto.', INVENTORY_VARIANT_UNKNOWN: 'Esta orden es anterior a las opciones de ese producto. Edítala y elige una opción antes de completarla.', INVENTORY_VARIANT_NOT_FOUND: 'La opción de uno de los productos de la orden ya no existe en el inventario.', INVENTORY_PRODUCT_NOT_FOUND: 'Uno de los productos de la orden ya no existe en el inventario.', INVENTORY_NOT_CONFIGURED: 'Uno de los productos no tiene inventario configurado.', INSUFFICIENT_STOCK_ON_COMPLETION: 'No hay suficiente inventario para completar esta orden.', COMPLETED_ORDER_PRODUCTS_LOCKED: 'No puedes modificar los productos de una orden cuyo inventario ya fue descontado.' }; const message = messages[e.message]; if (message) return res.status(400).json({ error: e.message, message }); console.error('orders error', e); return res.status(500).json({ error: 'SERVER_ERROR', message: 'No se pudo procesar la orden.' }); }
};
