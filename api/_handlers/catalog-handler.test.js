import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { createRequire } from 'node:module';
import Module from 'node:module';

// Subir fotos dejó de tener función propia: cuelga de /api/catalog?recurso=upload porque el
// plan de Vercel permite 12 funciones y estaban las 12. Esta prueba vigila las dos cosas que
// esa fusión pone en riesgo:
//
//   1. Que la puerta de subir siga pidiendo token. Es la operación más peligrosa del panel
//      —escribe archivos en un almacén público— y ahora comparte archivo con la lectura del
//      catálogo, que es pública.
//   2. Que un problema de @vercel/blob no tumbe la lectura del catálogo. Ya pasó una vez con
//      web-push y /api/orders: un require en la primera línea reventó el archivo entero y con
//      él la venta.

process.env.KV_REST_API_URL = 'https://kv-de-prueba.local';
process.env.KV_REST_API_TOKEN = 'token-de-prueba';

const require = createRequire(import.meta.url);
const { signToken } = require('../_lib/auth.cjs');

const SECRETO = 'secreto-de-prueba';
const ADMIN = { email: 'duena@tienda.com', secret: SECRETO, passwordHash: 'x' };
const CATALOGO = { settings: { storeName: 'Tienda', currency: 'RD$' }, products: [{ id: 'p1', name: 'Teclado', price: 1200, stockQty: 3 }], categories: [], version: 4 };

function kvEnMemoria(inicial = {}) {
  const datos = { ...inicial };
  const fetchFalso = vi.fn(async (url, opciones) => {
    const u = new URL(String(url));
    const [, accion, ...resto] = u.pathname.split('/');
    const clave = decodeURIComponent(resto.join('/'));
    if (accion === 'set') { try { datos[clave] = JSON.parse(opciones.body); } catch { /* da igual */ } return { ok: true, json: async () => ({ result: 'OK' }) }; }
    if (accion === 'get') return { ok: true, json: async () => ({ result: clave in datos ? JSON.stringify(datos[clave]) : null }) };
    return { ok: true, json: async () => ({ result: null }) };
  });
  return { datos, fetchFalso };
}

const respuesta = () => { const r = { codigo: 0, cuerpo: null, cabeceras: {}, setHeader(k, v) { r.cabeceras[String(k).toLowerCase()] = v; }, status(c) { r.codigo = c; return r; }, json(o) { r.cuerpo = o; return r; }, end() { return r; } }; return r; };
const conToken = () => `Bearer ${signToken({ email: ADMIN.email, exp: Date.now() + 60000 }, SECRETO)}`;

function cargarHandler({ rompiendoBlob = false } = {}) {
  for (const ruta of Object.keys(require.cache)) if (/(catalog-handler|upload-handler|upload-logic)\.cjs$/.test(ruta)) delete require.cache[ruta];
  const original = Module._load;
  if (rompiendoBlob) {
    Module._load = function (peticion, ...resto) {
      if (peticion === '@vercel/blob') throw new Error('no se pudo cargar @vercel/blob');
      return original.call(this, peticion, ...resto);
    };
  }
  const handler = (() => { try { return require('./catalog-handler.cjs'); } catch (e) { Module._load = original; throw e; } })();
  // El parche se mantiene durante la petición, no solo al cargar: el require es perezoso y eso
  // es justamente lo que se quiere comprobar.
  return async (req, res) => { try { return await handler(req, res); } finally { Module._load = original; } };
}

const fetchOriginal = global.fetch;
let errorOriginal;
beforeEach(() => { errorOriginal = console.error; console.error = vi.fn(); });
afterEach(() => { global.fetch = fetchOriginal; console.error = errorOriginal; });

describe('subir fotos cuelga del catálogo', () => {
  it('sin token no se sube nada', async () => {
    const { fetchFalso } = kvEnMemoria({ synaptic_admin: ADMIN, synaptic_catalog: CATALOGO });
    global.fetch = fetchFalso;
    const res = respuesta();
    await cargarHandler()({ method: 'POST', query: { recurso: 'upload' }, headers: {}, body: { dataUrl: 'data:image/png;base64,AAAA' } }, res);
    // 401 si hay almacén configurado, 503 si no lo hay: lo que NO puede pasar es un 200.
    expect([401, 503]).toContain(res.codigo);
    expect(res.codigo).not.toBe(200);
  });

  it('leer el catálogo sigue siendo público y no pasa por la puerta de subir', async () => {
    const { fetchFalso } = kvEnMemoria({ synaptic_catalog: CATALOGO });
    global.fetch = fetchFalso;
    const res = respuesta();
    await cargarHandler()({ method: 'GET', query: {}, headers: {} }, res);
    expect(res.codigo).toBe(200);
    expect(res.cuerpo.products).toHaveLength(1);
  });

  it('un método que no es POST ni DELETE no entra a subir', async () => {
    const { fetchFalso } = kvEnMemoria({ synaptic_admin: ADMIN, synaptic_catalog: CATALOGO });
    global.fetch = fetchFalso;
    const res = respuesta();
    await cargarHandler()({ method: 'GET', query: { recurso: 'upload' }, headers: { authorization: conToken() } }, res);
    expect([405, 503]).toContain(res.codigo);
  });

  it('el catálogo se lee aunque @vercel/blob no se pueda cargar', async () => {
    // La lección de web-push: lo que cuelga de una función no puede tumbar lo que ya vivía en
    // ella. Si alguien vuelve a poner el require arriba, esto falla aquí mismo.
    const { fetchFalso } = kvEnMemoria({ synaptic_catalog: CATALOGO });
    global.fetch = fetchFalso;
    const res = respuesta();
    await cargarHandler({ rompiendoBlob: true })({ method: 'GET', query: {}, headers: {} }, res);
    expect(res.codigo).toBe(200);
    expect(res.cuerpo.products).toHaveLength(1);
  });

  it('el archivo se puede cargar entero sin @vercel/blob', () => {
    expect(() => cargarHandler({ rompiendoBlob: true })).not.toThrow();
  });
});

// El GET de /api/catalog es la puerta por la que sale todo lo que la tienda enseña, y no pide
// token: la tienda tiene que poder pintarse sin iniciar sesión. Eso lo convierte en el sitio
// donde un ajuste privado se publica sin que nadie se entere, que es lo que pasó con el pin.
//
// Las pruebas de catalog-logic.cjs comprueban el filtro en sí. Estas comprueban que el filtro
// está puesto en el camino de verdad: una función correcta que nadie llama no protege nada.
describe('lo que el catálogo publica y lo que no', () => {
  const CON_PIN = { ...CATALOGO, settings: { storeName: 'Tienda', currency: 'RD$', whatsapp: '8090000000', pin: '1234', envio: { costo: 250 } } };

  const leer = async (guardado = CON_PIN) => {
    const { fetchFalso } = kvEnMemoria({ synaptic_catalog: guardado });
    global.fetch = fetchFalso;
    const res = respuesta();
    await cargarHandler()({ method: 'GET', query: {}, headers: {} }, res);
    return res;
  };

  it('no incluye el pin', async () => {
    const res = await leer();
    expect(res.codigo).toBe(200);
    expect('pin' in res.cuerpo.settings).toBe(false);
  });

  it('el pin no aparece por ninguna parte de la respuesta', async () => {
    expect(JSON.stringify((await leer()).cuerpo)).not.toContain('1234');
  });

  it('sigue trayendo todo lo que la tienda necesita para pintarse', async () => {
    const res = await leer();
    expect(res.cuerpo.settings.storeName).toBe('Tienda');
    expect(res.cuerpo.settings.whatsapp).toBe('8090000000');
    expect(res.cuerpo.settings.envio).toEqual({ costo: 250 });
    expect(res.cuerpo.products).toHaveLength(1);
    expect(res.cuerpo.version).toBe(4);
  });

  // robots.txt abre /api/catalog porque sin él la tienda se pinta vacía y Google la daba por
  // Soft 404. Abrirlo al rastreo lo vuelve indexable de paso, y lo que hay detrás es un JSON de
  // 28 KB: no es una página y competiría en los resultados con las que sí lo son. Dentro de un
  // JSON no cabe un <meta>, así que va por cabecera.
  it('se deja rastrear pero pide no ser indexado', async () => {
    expect((await leer()).cabeceras['x-robots-tag']).toBe('noindex');
  });

  it('pide no ser indexado también cuando no hay catálogo guardado', async () => {
    const { fetchFalso } = kvEnMemoria({});
    global.fetch = fetchFalso;
    const res = respuesta();
    await cargarHandler()({ method: 'GET', query: {}, headers: {} }, res);
    expect(res.codigo).toBe(200);
    expect(res.cabeceras['x-robots-tag']).toBe('noindex');
    expect('pin' in res.cuerpo.settings).toBe(false);
  });

  // Que el pin deje de publicarse no puede significar que se borre: el panel guarda lo que leyó,
  // y desde que la lectura no lo trae, el guardado tampoco lo manda.
  it('guardar los ajustes no borra el pin del almacén', async () => {
    const { datos, fetchFalso } = kvEnMemoria({ synaptic_admin: ADMIN, synaptic_catalog: CON_PIN });
    global.fetch = fetchFalso;
    const leido = respuesta();
    await cargarHandler()({ method: 'GET', query: {}, headers: {} }, leido);
    // El panel guarda exactamente lo que recibió, con el nombre cambiado.
    const res = respuesta();
    await cargarHandler()({
      method: 'POST', query: {}, headers: { authorization: conToken() },
      body: { settings: { ...leido.cuerpo.settings, storeName: 'Otro nombre' }, products: leido.cuerpo.products, categories: [], version: 4 },
    }, res);
    expect(res.codigo).toBe(200);
    expect(datos.synaptic_catalog.settings.pin).toBe('1234');
    expect(datos.synaptic_catalog.settings.storeName).toBe('Otro nombre');
  });
});
