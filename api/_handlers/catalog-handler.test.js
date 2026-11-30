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

const respuesta = () => { const r = { codigo: 0, cuerpo: null, setHeader() {}, status(c) { r.codigo = c; return r; }, json(o) { r.cuerpo = o; return r; }, end() { return r; } }; return r; };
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
