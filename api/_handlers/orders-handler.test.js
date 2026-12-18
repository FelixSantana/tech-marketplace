import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { createRequire } from 'node:module';
import Module from 'node:module';

// Esta prueba existe por una caida real en produccion.
//
// El modulo que envia los avisos de pedido se cargaba con un require en la primera linea de
// orders-handler. web-push publico una version que solo funciona como modulo ESM; el servidor
// de Vercel no sabe cargarla con require, el require fallo, y al fallar un require de la
// primera linea revienta el ARCHIVO ENTERO. /api/orders empezo a devolver 500 a todo, incluida
// la creacion de pedidos: la tienda dejo de poder vender por un aviso que es un extra.
//
// La leccion no es "fijar la version de web-push" —eso arregla este caso y no el siguiente—,
// sino que la venta no puede depender de que cargue el modulo de los avisos. Lo que se prueba
// aqui es eso: con el envio roto a proposito, el pedido se guarda igual.

process.env.KV_REST_API_URL = 'https://kv-de-prueba.local';
process.env.KV_REST_API_TOKEN = 'token-de-prueba';

const require = createRequire(import.meta.url);

const CATALOGO = {
  settings: { currency: 'RD$', storeName: 'Tienda' },
  products: [{ id: 'p1', name: 'Teclado', price: 1200, stockQty: 5 }],
  categories: [],
  version: 1,
};

// Un Redis de mentira en memoria, servido por el fetch global que usa kv.cjs.
function kvEnMemoria(inicial = {}) {
  const datos = { ...inicial };
  const fetchFalso = vi.fn(async (url) => {
    const u = new URL(String(url));
    const [, accion, ...resto] = u.pathname.split('/');
    const clave = decodeURIComponent(resto.join('/'));
    if (accion === 'get') return { ok: true, json: async () => ({ result: clave in datos ? JSON.stringify(datos[clave]) : null }) };
    if (accion === 'set') return { ok: true, json: async () => ({ result: 'OK' }) };
    return { ok: true, json: async () => ({ result: null }) };
  });
  // kvSet manda el valor en el cuerpo; se guarda para que las lecturas siguientes lo vean.
  const original = fetchFalso.getMockImplementation();
  fetchFalso.mockImplementation(async (url, opciones) => {
    const u = new URL(String(url));
    const [, accion, ...resto] = u.pathname.split('/');
    if (accion === 'set') { try { datos[decodeURIComponent(resto.join('/'))] = JSON.parse(opciones.body); } catch { /* da igual */ } }
    return original(url, opciones);
  });
  return { datos, fetchFalso };
}

function peticionDePedido() {
  return {
    method: 'POST',
    headers: { 'x-forwarded-host': 'mi-tienda.com' },
    socket: { remoteAddress: '1.2.3.4' },
    body: { source: 'whatsapp_checkout', customerName: 'Jose', phone: '8095551234', products: [{ productId: 'p1', quantity: 1 }] },
  };
}

function respuesta() {
  const r = { codigo: 0, cuerpo: null, setHeader() {}, status(c) { r.codigo = c; return r; }, json(o) { r.cuerpo = o; return r; }, end() { return r; } };
  return r;
}

// Carga orders-handler de cero, opcionalmente con 'web-push' imposible de cargar, que es
// exactamente lo que pasaba en el servidor.
function cargarHandler({ rompiendoWebPush = false, rompiendoCotizaciones = false, rompiendoClientes = false } = {}) {
  for (const ruta of Object.keys(require.cache)) {
    if (/(orders-handler|cotizaciones-handler|push-envio|push|clientes)\.cjs$/.test(ruta)) delete require.cache[ruta];
  }
  const cargarOriginal = Module._load;
  if (rompiendoWebPush || rompiendoCotizaciones || rompiendoClientes) {
    Module._load = function (peticion, ...resto) {
      if (rompiendoWebPush && peticion === 'web-push') { const e = new Error('require() of ES Module not supported'); e.code = 'ERR_REQUIRE_ESM'; throw e; }
      if (rompiendoCotizaciones && /cotizaciones-handler/.test(peticion)) throw new Error('modulo roto a proposito');
      if (rompiendoClientes && /_lib\/clientes/.test(peticion)) throw new Error('agenda rota a proposito');
      return cargarOriginal.call(this, peticion, ...resto);
    };
  }
  // El parche se queda puesto mientras dure la peticion, no solo mientras se carga el archivo:
  // los dos modulos entran con un require PEREZOSO, dentro de la funcion que los usa, y eso es
  // justamente lo que se quiere comprobar.
  const handler = (() => { try { return require('./orders-handler.cjs'); } catch (e) { Module._load = cargarOriginal; throw e; } })();
  return async (req, res) => { try { return await handler(req, res); } finally { Module._load = cargarOriginal; } };
}

const fetchOriginal = global.fetch;
let errorOriginal;

beforeEach(() => {
  errorOriginal = console.error;
  console.error = vi.fn();
  process.env.VAPID_PUBLIC_KEY = 'publica-de-prueba';
  process.env.VAPID_PRIVATE_KEY = 'privada-de-prueba';
});

afterEach(() => {
  global.fetch = fetchOriginal;
  console.error = errorOriginal;
  delete process.env.VAPID_PUBLIC_KEY;
  delete process.env.VAPID_PRIVATE_KEY;
});

describe('crear un pedido desde la tienda', () => {
  it('se guarda aunque el módulo de avisos no se pueda cargar', async () => {
    // El caso de la caida: hay claves configuradas, asi que el aviso SE INTENTA, y el modulo
    // de envio no carga. El pedido tiene que salir igual.
    const { datos, fetchFalso } = kvEnMemoria({ synaptic_catalog: CATALOGO, synaptic_push_subs: [{ endpoint: 'https://x/y', keys: { p256dh: 'a', auth: 'b' } }] });
    global.fetch = fetchFalso;

    const handler = cargarHandler({ rompiendoWebPush: true });
    const res = respuesta();
    await handler(peticionDePedido(), res);

    expect(res.codigo).toBe(201);
    expect(res.cuerpo.ok).toBe(true);
    expect(datos.synaptic_orders).toHaveLength(1);
    expect(datos.synaptic_orders[0].customerName).toBe('Jose');
  });

  it('se guarda cuando no hay avisos configurados', async () => {
    delete process.env.VAPID_PUBLIC_KEY;
    delete process.env.VAPID_PRIVATE_KEY;
    const { datos, fetchFalso } = kvEnMemoria({ synaptic_catalog: CATALOGO });
    global.fetch = fetchFalso;

    const handler = cargarHandler();
    const res = respuesta();
    await handler(peticionDePedido(), res);

    expect(res.codigo).toBe(201);
    expect(datos.synaptic_orders).toHaveLength(1);
  });

  it('el archivo se puede cargar entero sin web-push', () => {
    // Si alguien vuelve a poner el require arriba, esto falla aqui mismo.
    expect(() => cargarHandler({ rompiendoWebPush: true })).not.toThrow();
  });
});

// --- Cotizaciones ---
//
// Cuelgan de esta misma funcion (?recurso=cotizaciones) porque el plan de Vercel permite 12 y
// ya hay 12. Compartir puerta trae un riesgo que no existia: /api/orders es la UNICA ruta con
// una via publica —el cliente crea su pedido al comprar—, y las cotizaciones no tienen ninguna.
// Lo que se prueba aqui, antes que nada, es que esa via publica no llega hasta ellas.

const { signToken } = require('./../_lib/auth.cjs');
const SECRETO = 'secreto-de-prueba';
const ADMIN = { email: 'duena@tienda.com', secret: SECRETO, passwordHash: 'x' };

function peticionDeCotizacion(method, body, { conToken = true } = {}) {
  return {
    method,
    query: { recurso: 'cotizaciones' },
    headers: conToken ? { authorization: `Bearer ${signToken({ email: ADMIN.email, exp: Date.now() + 60000 }, SECRETO)}` } : {},
    socket: { remoteAddress: '1.2.3.4' },
    body,
  };
}

describe('las cotizaciones comparten puerta con las órdenes', () => {
  it('sin token no se llega a ellas', async () => {
    const { fetchFalso } = kvEnMemoria({ synaptic_admin: ADMIN });
    global.fetch = fetchFalso;
    const res = respuesta();
    await cargarHandler()(peticionDeCotizacion('GET', {}, { conToken: false }), res);
    expect(res.codigo).toBe(401);
  });

  it('un POST público no puede colarse por el camino de las cotizaciones', async () => {
    // El reparto mira `recurso` ANTES de la via publica justo para esto: si se mirase despues,
    // un visitante con source=whatsapp_checkout entraria sin token.
    const { datos, fetchFalso } = kvEnMemoria({ synaptic_admin: ADMIN, synaptic_catalog: CATALOGO });
    global.fetch = fetchFalso;
    const res = respuesta();
    const peticion = peticionDeCotizacion('POST', { source: 'whatsapp_checkout', cliente: 'Colado', lineas: [{ descripcion: 'X', cantidad: 1, precio: 1 }] }, { conToken: false });
    await cargarHandler()(peticion, res);
    expect(res.codigo).toBe(401);
    expect(datos.synaptic_cotizaciones).toBeUndefined();
  });

  it('crea, numera, edita y borra', async () => {
    const { datos, fetchFalso } = kvEnMemoria({ synaptic_admin: ADMIN });
    global.fetch = fetchFalso;
    const handler = cargarHandler();

    const crear = respuesta();
    await handler(peticionDeCotizacion('POST', { cliente: 'Mini Sweet World', lineas: [{ descripcion: 'Laptop', cantidad: 2, precio: 1500 }] }), crear);
    expect(crear.codigo).toBe(201);
    expect(crear.cuerpo.cotizacion.numero).toBe(1);
    expect(crear.cuerpo.cotizacion.total).toBe(3000);

    const segunda = respuesta();
    await handler(peticionDeCotizacion('POST', { cliente: 'Otro', lineas: [{ descripcion: 'Mouse', cantidad: 1, precio: 500 }] }), segunda);
    expect(segunda.cuerpo.cotizacion.numero).toBe(2);

    const id = crear.cuerpo.cotizacion.id;
    const editar = respuesta();
    await handler(peticionDeCotizacion('PUT', { id, cliente: 'Mini Sweet World', estado: 'aceptada', lineas: [{ descripcion: 'Laptop', cantidad: 3, precio: 1500 }] }), editar);
    expect(editar.cuerpo.cotizacion.total).toBe(4500);
    expect(editar.cuerpo.cotizacion.estado).toBe('aceptada');
    expect(editar.cuerpo.cotizacion.numero).toBe(1);

    const borrar = respuesta();
    await handler(peticionDeCotizacion('DELETE', { id }), borrar);
    expect(borrar.codigo).toBe(200);
    expect(datos.synaptic_cotizaciones).toHaveLength(1);

    // Borrar la #0001 no libera su numero: la siguiente es la #0003.
    const tercera = respuesta();
    await handler(peticionDeCotizacion('POST', { cliente: 'Tercero', lineas: [{ descripcion: 'Cable', cantidad: 1, precio: 100 }] }), tercera);
    expect(tercera.cuerpo.cotizacion.numero).toBe(3);
  });

  it('no guarda un papel sin cliente ni uno sin renglones', async () => {
    const { datos, fetchFalso } = kvEnMemoria({ synaptic_admin: ADMIN });
    global.fetch = fetchFalso;
    const handler = cargarHandler();

    const sinCliente = respuesta();
    await handler(peticionDeCotizacion('POST', { cliente: '  ', lineas: [{ descripcion: 'X', cantidad: 1, precio: 1 }] }), sinCliente);
    expect(sinCliente.codigo).toBe(400);

    const sinRenglones = respuesta();
    await handler(peticionDeCotizacion('POST', { cliente: 'Alguien', lineas: [{ descripcion: '  ', cantidad: 1, precio: 1 }] }), sinRenglones);
    expect(sinRenglones.codigo).toBe(400);
    expect(datos.synaptic_cotizaciones).toBeUndefined();
  });

  it('ignora el total que venga escrito y suma los renglones', async () => {
    const { fetchFalso } = kvEnMemoria({ synaptic_admin: ADMIN });
    global.fetch = fetchFalso;
    const res = respuesta();
    await cargarHandler()(peticionDeCotizacion('POST', { cliente: 'A', total: 1, lineas: [{ descripcion: 'X', cantidad: 4, precio: 250 }] }), res);
    expect(res.cuerpo.cotizacion.total).toBe(1000);
  });

  it('las órdenes siguen funcionando con el módulo de cotizaciones roto', async () => {
    // La misma leccion que con web-push: lo que cuelga de esta funcion no puede tumbar la venta.
    const { datos, fetchFalso } = kvEnMemoria({ synaptic_catalog: CATALOGO });
    global.fetch = fetchFalso;
    const res = respuesta();
    await cargarHandler({ rompiendoCotizaciones: true })(peticionDePedido(), res);
    expect(res.codigo).toBe(201);
    expect(datos.synaptic_orders).toHaveLength(1);
  });
});

describe('convertir una cotización en orden', () => {
  // Se hace en el servidor, en una sola llamada. Con dos llamadas desde el panel, un fallo en
  // la segunda dejaba una orden creada y una cotización que no sabía que ya se había
  // convertido: la siguiente pulsación creaba una orden duplicada, y eso se descubre cuando ya
  // se mandó el pedido dos veces.
  const COT = {
    id: 'cot_1', numero: 1, sufijo: 'A', fecha: '2026-11-20', cliente: 'Mini Sweet World',
    clienteDireccion: 'Santo Domingo', clienteTelefono: '809-555-0144', vendedor: 'Felix',
    validezDias: 30, condicionPago: '', itbisPorciento: 18, itbisIncluido: true, moneda: '',
    nota: '', estado: 'aceptada', total: 7000,
    lineas: [
      { descripcion: 'Teclado', detalle: '', cantidad: 2, precio: 1200, itbis: true, productId: 'p1' },
      { descripcion: 'Instalación en sitio', detalle: '', cantidad: 1, precio: 4600, itbis: false },
    ],
  };
  const convertir = (id = 'cot_1') => peticionDeCotizacion('POST', { accion: 'convertir', id });

  it('crea la orden con los renglones del catálogo y los sueltos', async () => {
    const { datos, fetchFalso } = kvEnMemoria({ synaptic_admin: ADMIN, synaptic_catalog: CATALOGO, synaptic_cotizaciones: [COT] });
    global.fetch = fetchFalso;
    const r = respuesta();
    await cargarHandler()(convertir(), r);
    expect(r.codigo).toBe(201);
    const orden = datos.synaptic_orders[0];
    expect(orden.customerName).toBe('Mini Sweet World');
    expect(orden.phone).toBe('8095550144');
    expect(orden.products.map((p) => p.productId)).toEqual(['p1', null]);
    // El total de la orden es el de la cotización al céntimo: se cobra lo prometido en el papel.
    expect(orden.total).toBe(7000);
    expect(orden.cotizacionId).toBe('cot_1');
    expect(orden.notes).toContain('20261120-A');
  });

  it('la cotización queda marcada y apuntando a la orden', async () => {
    const { datos, fetchFalso } = kvEnMemoria({ synaptic_admin: ADMIN, synaptic_catalog: CATALOGO, synaptic_cotizaciones: [COT] });
    global.fetch = fetchFalso;
    await cargarHandler()(convertir(), respuesta());
    expect(datos.synaptic_cotizaciones[0].ordenId).toBe(datos.synaptic_orders[0].id);
  });

  it('NO se convierte dos veces', async () => {
    const { datos, fetchFalso } = kvEnMemoria({ synaptic_admin: ADMIN, synaptic_catalog: CATALOGO, synaptic_cotizaciones: [COT] });
    global.fetch = fetchFalso;
    const handler = cargarHandler();
    await handler(convertir(), respuesta());
    const segunda = respuesta();
    await handler(convertir(), segunda);
    expect(segunda.codigo).toBe(409);
    expect(datos.synaptic_orders).toHaveLength(1);
  });

  it('editar la cotización después no borra el enlace a la orden', async () => {
    const { datos, fetchFalso } = kvEnMemoria({ synaptic_admin: ADMIN, synaptic_catalog: CATALOGO, synaptic_cotizaciones: [COT] });
    global.fetch = fetchFalso;
    const handler = cargarHandler();
    await handler(convertir(), respuesta());
    await handler(peticionDeCotizacion('PUT', { id: 'cot_1', cliente: 'Otro nombre', lineas: [{ descripcion: 'X', cantidad: 1, precio: 10 }] }), respuesta());
    expect(datos.synaptic_cotizaciones[0].ordenId).toBeTruthy();
  });

  it('una cotización que ya no está da 404', async () => {
    const { fetchFalso } = kvEnMemoria({ synaptic_admin: ADMIN, synaptic_catalog: CATALOGO, synaptic_cotizaciones: [] });
    global.fetch = fetchFalso;
    const r = respuesta();
    await cargarHandler()(convertir('cot_fantasma'), r);
    expect(r.codigo).toBe(404);
  });

  it('sin token no se convierte nada', async () => {
    const { datos, fetchFalso } = kvEnMemoria({ synaptic_admin: ADMIN, synaptic_catalog: CATALOGO, synaptic_cotizaciones: [COT] });
    global.fetch = fetchFalso;
    const r = respuesta();
    await cargarHandler()(peticionDeCotizacion('POST', { accion: 'convertir', id: 'cot_1' }, { conToken: false }), r);
    expect(r.codigo).toBe(401);
    expect(datos.synaptic_orders).toBeUndefined();
  });
});

describe('facturar', () => {
  // Dos facturas por la misma venta es un problema de contabilidad, no un detalle. Por eso la
  // conversión se hace en el servidor y en una sola llamada, igual que la de cotización a orden.
  const AJUSTES = { ...CATALOGO, settings: { ...CATALOGO.settings, cotizacion: { vendedor: 'Felix', condicionPago: '100% contra entrega', itbisPorciento: 18, itbisIncluido: true } } };
  const ORDEN = {
    id: 'ord_1', customerName: 'Juan Pérez', phone: '8095551111',
    products: [{ productId: 'p1', variantId: null, name: 'Teclado', quantity: 2, unitPrice: 1200, subtotal: 2400 }],
    subtotal: 2400, shipping: 250, discount: 400, total: 2250,
    status: 'paid', paymentStatus: 'paid', pago: { metodo: 'Transferencia', referencia: '88451' },
    delivery: { modo: 'domicilio', direccion: 'Calle 1' }, createdAt: '2026-11-20T00:00:00.000Z',
  };
  const COT = {
    id: 'cot_1', numero: 1, sufijo: 'A', fecha: '2026-11-20', cliente: 'Mini Sweet World',
    clienteDireccion: 'Santo Domingo', clienteTelefono: '8095550144', vendedor: 'Felix',
    condicionPago: '50% de avance', itbisPorciento: 18, itbisIncluido: true, moneda: '', nota: 'Nota',
    estado: 'aceptada', total: 7000,
    lineas: [{ descripcion: 'Teclado', detalle: '', cantidad: 2, precio: 1200, itbis: true }, { descripcion: 'Servicio', detalle: '', cantidad: 1, precio: 4600, itbis: false }],
  };
  const pedir = (body, opciones) => ({ ...peticionDeCotizacion('POST', body, opciones), query: { recurso: 'facturas' } });

  it('factura una orden conservando descuento, envío y lo que ya se cobró', async () => {
    const { datos, fetchFalso } = kvEnMemoria({ synaptic_admin: ADMIN, synaptic_catalog: AJUSTES, synaptic_orders: [ORDEN] });
    global.fetch = fetchFalso;
    const r = respuesta();
    await cargarHandler()(pedir({ accion: 'desde-orden', id: 'ord_1' }), r);
    expect(r.codigo).toBe(201);
    const f = datos.synaptic_facturas[0];
    expect(f.numero).toBe(1);
    expect(f.cliente).toBe('Juan Pérez');
    expect(f.descuento).toBe(400);
    expect(f.envio).toBe(250);
    // El total de la factura es el de la orden: 2400 − 400 + 250.
    expect(f.total).toBe(2250);
    // Ya estaba cobrada, así que sale PAGADA con su método y referencia.
    expect(f.estadoPago).toBe('pagada');
    expect(f.metodoPago).toBe('Transferencia');
    expect(f.referenciaPago).toBe('88451');
    expect(f.ordenId).toBe('ord_1');
  });

  it('una orden sin cobrar sale como pendiente', async () => {
    const { datos, fetchFalso } = kvEnMemoria({ synaptic_admin: ADMIN, synaptic_catalog: AJUSTES, synaptic_orders: [{ ...ORDEN, paymentStatus: 'pending', pago: null }] });
    global.fetch = fetchFalso;
    await cargarHandler()(pedir({ accion: 'desde-orden', id: 'ord_1' }), respuesta());
    expect(datos.synaptic_facturas[0].estadoPago).toBe('pendiente');
  });

  it('NO factura la misma orden dos veces', async () => {
    const { datos, fetchFalso } = kvEnMemoria({ synaptic_admin: ADMIN, synaptic_catalog: AJUSTES, synaptic_orders: [ORDEN] });
    global.fetch = fetchFalso;
    const handler = cargarHandler();
    await handler(pedir({ accion: 'desde-orden', id: 'ord_1' }), respuesta());
    const segunda = respuesta();
    await handler(pedir({ accion: 'desde-orden', id: 'ord_1' }), segunda);
    expect(segunda.codigo).toBe(409);
    expect(datos.synaptic_facturas).toHaveLength(1);
    expect(datos.synaptic_orders[0].facturaId).toBe(datos.synaptic_facturas[0].id);
  });

  it('factura una cotización respetando qué renglón llevaba ITBIS', async () => {
    // La cotización sí guarda renglón a renglón lo exento: el papel que firmó el cliente tiene
    // que ser el mismo que el que se le cobra.
    const { datos, fetchFalso } = kvEnMemoria({ synaptic_admin: ADMIN, synaptic_catalog: AJUSTES, synaptic_cotizaciones: [COT] });
    global.fetch = fetchFalso;
    const r = respuesta();
    await cargarHandler()(pedir({ accion: 'desde-cotizacion', id: 'cot_1' }), r);
    expect(r.codigo).toBe(201);
    const f = datos.synaptic_facturas[0];
    expect(f.lineas.map((l) => l.itbis)).toEqual([true, false]);
    // Mismo total que la cotización: 2400 + 4600.
    expect(f.total).toBe(7000);
    expect(f.cotizacionId).toBe('cot_1');
    expect(datos.synaptic_cotizaciones[0].facturaId).toBe(f.id);
  });

  it('NO factura la misma cotización dos veces', async () => {
    const { datos, fetchFalso } = kvEnMemoria({ synaptic_admin: ADMIN, synaptic_catalog: AJUSTES, synaptic_cotizaciones: [COT] });
    global.fetch = fetchFalso;
    const handler = cargarHandler();
    await handler(pedir({ accion: 'desde-cotizacion', id: 'cot_1' }), respuesta());
    const segunda = respuesta();
    await handler(pedir({ accion: 'desde-cotizacion', id: 'cot_1' }), segunda);
    expect(segunda.codigo).toBe(409);
    expect(datos.synaptic_facturas).toHaveLength(1);
  });

  it('el número corre del mayor, no de cuántas hay', async () => {
    // Borrar la FAC-0007 no puede hacer que la siguiente vuelva a llamarse FAC-0007.
    const { datos, fetchFalso } = kvEnMemoria({ synaptic_admin: ADMIN, synaptic_catalog: AJUSTES, synaptic_orders: [ORDEN], synaptic_facturas: [{ id: 'f_viejo', numero: 7 }] });
    global.fetch = fetchFalso;
    await cargarHandler()(pedir({ accion: 'desde-orden', id: 'ord_1' }), respuesta());
    expect(datos.synaptic_facturas[0].numero).toBe(8);
  });

  it('editar la cotización después no borra el enlace a su factura', async () => {
    const { datos, fetchFalso } = kvEnMemoria({ synaptic_admin: ADMIN, synaptic_catalog: AJUSTES, synaptic_cotizaciones: [COT] });
    global.fetch = fetchFalso;
    const handler = cargarHandler();
    await handler(pedir({ accion: 'desde-cotizacion', id: 'cot_1' }), respuesta());
    await handler(peticionDeCotizacion('PUT', { id: 'cot_1', cliente: 'Otro', lineas: [{ descripcion: 'X', cantidad: 1, precio: 10 }] }), respuesta());
    expect(datos.synaptic_cotizaciones[0].facturaId).toBeTruthy();
  });

  it('un origen que ya no está da 404', async () => {
    const { fetchFalso } = kvEnMemoria({ synaptic_admin: ADMIN, synaptic_catalog: AJUSTES, synaptic_orders: [] });
    global.fetch = fetchFalso;
    const r = respuesta();
    await cargarHandler()(pedir({ accion: 'desde-orden', id: 'ord_fantasma' }), r);
    expect(r.codigo).toBe(404);
  });

  it('sin token no se factura nada', async () => {
    const { datos, fetchFalso } = kvEnMemoria({ synaptic_admin: ADMIN, synaptic_catalog: AJUSTES, synaptic_orders: [ORDEN] });
    global.fetch = fetchFalso;
    const r = respuesta();
    await cargarHandler()(pedir({ accion: 'desde-orden', id: 'ord_1' }, { conToken: false }), r);
    expect(r.codigo).toBe(401);
    expect(datos.synaptic_facturas).toBeUndefined();
  });

  it('un POST público con source=whatsapp_checkout no entra por facturas', async () => {
    const { datos, fetchFalso } = kvEnMemoria({ synaptic_admin: ADMIN, synaptic_catalog: AJUSTES, synaptic_orders: [ORDEN] });
    global.fetch = fetchFalso;
    const r = respuesta();
    await cargarHandler()(pedir({ source: 'whatsapp_checkout', accion: 'desde-orden', id: 'ord_1' }, { conToken: false }), r);
    expect(r.codigo).toBe(401);
    expect(datos.synaptic_facturas).toBeUndefined();
  });
});

// --- El pedido da de alta a su cliente ---
//
// Lo que se vigila aquí es sobre todo lo segundo: que la agenda no pueda tumbar la venta. El
// alta del cliente es una comodidad; el pedido es el negocio.
describe('el cliente que llega con un pedido', () => {
  const conCliente = (datos) => (datos.synaptic_clientes || []);

  it('queda guardado en la agenda con lo que escribió al pedir', async () => {
    const { datos, fetchFalso } = kvEnMemoria({ synaptic_catalog: CATALOGO });
    global.fetch = fetchFalso;
    const res = respuesta();
    await cargarHandler()(peticionDePedido(), res);

    expect(res.codigo).toBe(201);
    const agenda = conCliente(datos);
    expect(agenda).toHaveLength(1);
    expect(agenda[0]).toMatchObject({ nombre: 'Jose', telefono: '8095551234' });
    // Y el pedido apunta a la ficha, que es lo que luego lleva la garantía a su nombre.
    expect(datos.synaptic_orders[0].clienteId).toBe(agenda[0].id);
  });

  it('el segundo pedido del mismo número no crea otra ficha', async () => {
    const { datos, fetchFalso } = kvEnMemoria({ synaptic_catalog: CATALOGO });
    global.fetch = fetchFalso;
    await cargarHandler()(peticionDePedido(), respuesta());
    // Mismo número con el 1 de país delante y el nombre escrito de otra forma.
    const otro = peticionDePedido();
    otro.body = { ...otro.body, customerName: 'jose p', phone: '18095551234' };
    await cargarHandler()(otro, respuesta());

    expect(conCliente(datos)).toHaveLength(1);
    expect(conCliente(datos)[0].nombre).toBe('Jose');
    expect(datos.synaptic_orders).toHaveLength(2);
    expect(datos.synaptic_orders[0].clienteId).toBe(conCliente(datos)[0].id);
  });

  it('EL PEDIDO SE GUARDA AUNQUE LA AGENDA ESTÉ ROTA', async () => {
    const { datos, fetchFalso } = kvEnMemoria({ synaptic_catalog: CATALOGO });
    global.fetch = fetchFalso;
    const res = respuesta();
    await cargarHandler({ rompiendoClientes: true })(peticionDePedido(), res);

    expect(res.codigo).toBe(201);
    expect(datos.synaptic_orders).toHaveLength(1);
    expect(datos.synaptic_orders[0].clienteId).toBe('');
    expect(datos.synaptic_clientes).toBeUndefined();
  });
});

// La via publica de las solicitudes de cotizacion: /api/orders?recurso=solicitud.
//
// Vive en esta funcion y no en cotizaciones-handler porque aquella no tiene ni una operacion
// publica —su reparto va DESPUES del control de token, justamente para que no pueda tenerla—.
// Lo que se vigila aqui es que esta puerta abierta no se lleve por delante nada de lo de al
// lado: que no cree ordenes, que no toque inventario y que no pueda colarse por el camino de
// los pedidos.
function peticionDeSolicitud(extra = {}) {
  return {
    method: 'POST',
    headers: { 'x-forwarded-host': 'mi-tienda.com' },
    socket: { remoteAddress: '5.6.7.8' },
    query: { recurso: 'solicitud' },
    body: { nombre: 'Ana Pérez', telefono: '809-555-1234', necesita: 'Quince laptops para la oficina', ...extra },
  };
}

describe('pedir una cotización desde la tienda', () => {
  it('se guarda como cotización solicitada, sin token ninguno', async () => {
    const { datos, fetchFalso } = kvEnMemoria({ synaptic_catalog: CATALOGO });
    global.fetch = fetchFalso;
    const res = respuesta();
    await cargarHandler()(peticionDeSolicitud(), res);

    expect(res.codigo).toBe(201);
    expect(res.cuerpo.ok).toBe(true);
    expect(datos.synaptic_cotizaciones).toHaveLength(1);
    const cot = datos.synaptic_cotizaciones[0];
    expect(cot.estado).toBe('solicitada');
    expect(cot.cliente).toBe('Ana Pérez');
    expect(cot.clienteTelefono).toBe('8095551234');
    expect(cot.nota).toContain('Quince laptops para la oficina');
  });

  // UNA SOLICITUD NO ES UNA VENTA. Si creara una orden, apartaria unidades de un inventario que
  // nadie ha comprado y la tienda enseñaria menos stock del que tiene.
  it('no crea ninguna orden ni aparta inventario', async () => {
    const { datos, fetchFalso } = kvEnMemoria({ synaptic_catalog: CATALOGO });
    global.fetch = fetchFalso;
    await cargarHandler()(peticionDeSolicitud(), respuesta());

    expect(datos.synaptic_orders).toBeUndefined();
    expect(datos.synaptic_reservas).toBeUndefined();
    expect(datos.synaptic_catalog.products[0].stockQty).toBe(5);
  });

  // El cinturon y los tirantes: aunque alguien mande el cuerpo de un pedido con este recurso,
  // no puede salir una orden por el camino de al lado.
  it('un cuerpo de pedido con este recurso tampoco crea una orden', async () => {
    const { datos, fetchFalso } = kvEnMemoria({ synaptic_catalog: CATALOGO });
    global.fetch = fetchFalso;
    const res = respuesta();
    await cargarHandler()(peticionDeSolicitud({ source: 'whatsapp_checkout', customerName: 'Jose', products: [{ productId: 'p1', quantity: 1 }] }), res);

    expect(datos.synaptic_orders).toBeUndefined();
    expect(res.codigo).toBe(201);
    expect(datos.synaptic_cotizaciones).toHaveLength(1);
  });

  it('da de alta al cliente en la agenda', async () => {
    const { datos, fetchFalso } = kvEnMemoria({ synaptic_catalog: CATALOGO });
    global.fetch = fetchFalso;
    await cargarHandler()(peticionDeSolicitud({ correo: 'ana@ejemplo.com' }), respuesta());

    expect(datos.synaptic_clientes).toHaveLength(1);
    expect(datos.synaptic_clientes[0].telefono).toBe('8095551234');
    expect(datos.synaptic_cotizaciones[0].clienteId).toBe(datos.synaptic_clientes[0].id);
  });

  // La misma leccion que con los pedidos: lo que no se puede perder es la solicitud.
  it('LA SOLICITUD SE GUARDA AUNQUE LA AGENDA ESTÉ ROTA', async () => {
    const { datos, fetchFalso } = kvEnMemoria({ synaptic_catalog: CATALOGO });
    global.fetch = fetchFalso;
    const res = respuesta();
    await cargarHandler({ rompiendoClientes: true })(peticionDeSolicitud(), res);

    expect(res.codigo).toBe(201);
    expect(datos.synaptic_cotizaciones).toHaveLength(1);
    expect(datos.synaptic_cotizaciones[0].clienteId).toBe('');
  });

  it('se guarda aunque el módulo de avisos no se pueda cargar', async () => {
    const { datos, fetchFalso } = kvEnMemoria({ synaptic_catalog: CATALOGO, synaptic_push_subs: [{ endpoint: 'https://x/y', keys: { p256dh: 'a', auth: 'b' } }] });
    global.fetch = fetchFalso;
    const res = respuesta();
    await cargarHandler({ rompiendoWebPush: true })(peticionDeSolicitud(), res);

    expect(res.codigo).toBe(201);
    expect(datos.synaptic_cotizaciones).toHaveLength(1);
  });

  it('rechaza lo que le falta y dice qué campo es', async () => {
    const { datos, fetchFalso } = kvEnMemoria({ synaptic_catalog: CATALOGO });
    global.fetch = fetchFalso;
    for (const [campo, valor] of [['nombre', ''], ['telefono', '12'], ['necesita', 'hola']]) {
      const res = respuesta();
      await cargarHandler()(peticionDeSolicitud({ [campo]: valor }), res);
      expect(res.codigo).toBe(400);
      expect(res.cuerpo.campo).toBe(campo);
      expect(res.cuerpo.message).toBeTruthy();
    }
    expect(datos.synaptic_cotizaciones).toBeUndefined();
  });

  it('no se pueden leer las cotizaciones por esta puerta', async () => {
    const { fetchFalso } = kvEnMemoria({ synaptic_catalog: CATALOGO, synaptic_cotizaciones: [{ id: 'cot_1', cliente: 'Secreto' }] });
    global.fetch = fetchFalso;
    const res = respuesta();
    await cargarHandler()({ ...peticionDeSolicitud(), method: 'GET' }, res);

    expect(res.codigo).toBe(405);
    expect(JSON.stringify(res.cuerpo)).not.toContain('Secreto');
  });

  // Sin freno, esta puerta llena la lista de cotizaciones —que tiene tope— de basura, y empuja
  // fuera las solicitudes de verdad.
  it('corta a quien mande demasiadas seguidas', async () => {
    const { datos, fetchFalso } = kvEnMemoria({ synaptic_catalog: CATALOGO });
    global.fetch = fetchFalso;
    const handler = cargarHandler();
    let cortadas = 0;
    for (let i = 0; i < 12; i += 1) {
      const res = respuesta();
      await handler(peticionDeSolicitud(), res);
      if (res.codigo === 429) cortadas += 1;
    }
    expect(cortadas).toBeGreaterThan(0);
    expect(datos.synaptic_cotizaciones.length).toBeLessThan(12);
  });

  it('lo que se le devuelve al visitante no lleva datos de dentro', async () => {
    const { fetchFalso } = kvEnMemoria({ synaptic_catalog: CATALOGO });
    global.fetch = fetchFalso;
    const res = respuesta();
    await cargarHandler()(peticionDeSolicitud(), res);

    expect(res.cuerpo).toEqual({ ok: true });
  });
});
