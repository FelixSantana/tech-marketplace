import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { createRequire } from 'node:module';

// La ficha de producto. Como la portada, esta en el camino de las visitas y de los rastreadores,
// asi que lo que se vigila es que no pueda romperse y que cada producto tenga UNA direccion.

process.env.KV_REST_API_URL = 'https://kv-de-prueba.local';
process.env.KV_REST_API_TOKEN = 'token-de-prueba';

const require = createRequire(import.meta.url);
const handler = require('./producto-handler.cjs');

const HTML = '<!doctype html><html lang="es"><head><title>Mi tienda</title></head><body><div id="root"></div></body></html>';

const CATALOGO = {
  settings: { storeName: 'Synaptic Tech', currency: 'RD$' },
  products: [
    { id: 'p_1_5x771', name: 'Audífonos Bluetooth Xtech Disney Stitch', price: 1800, category: 'Accesorios' },
    { id: 'p_2_wr07e', name: 'Power Bank Agiler 20.000 mAh', price: 2400, category: 'Accesorios' },
    { id: 'p_3_ccccc', name: '', price: 500, category: 'Cables' },
  ],
};

const peticion = (slug) => ({
  method: 'GET',
  query: { slug },
  headers: { host: 'mi-tienda.com', 'x-forwarded-proto': 'https' },
});

function respuesta() {
  const r = {
    codigo: 200, cuerpo: '', cabeceras: {},
    setHeader(k, v) { r.cabeceras[k.toLowerCase()] = v; },
    set statusCode(c) { r.codigo = c; },
    get statusCode() { return r.codigo; },
    end(c) { r.cuerpo = String(c == null ? '' : c); return r; },
  };
  return r;
}

const fetchOriginal = global.fetch;

function montarFetch({ htmlOk = true, catalogo = CATALOGO, catalogoRompe = false } = {}) {
  global.fetch = vi.fn(async (url) => {
    if (String(url).includes('tienda.html')) {
      return htmlOk ? { ok: true, status: 200, text: async () => HTML } : { ok: false, status: 500, text: async () => '' };
    }
    if (catalogoRompe) throw new Error('la base de datos no responde');
    return { ok: true, json: async () => ({ result: catalogo === null ? null : JSON.stringify(catalogo) }) };
  });
}

beforeEach(() => montarFetch());
afterEach(() => { global.fetch = fetchOriginal; });

const correr = async (slug) => { const res = respuesta(); await handler(peticion(slug), res); return res; };

const SLUG_BUENO = 'audifonos-bluetooth-xtech-disney-stitch-5x771';

describe('la ficha de producto', () => {
  it('sirve el producto cuando el slug es el actual', async () => {
    const res = await correr(SLUG_BUENO);
    expect(res.codigo).toBe(200);
    expect(res.cabeceras['content-type']).toMatch(/^text\/html/);
    expect(res.cuerpo).toContain('Audífonos Bluetooth Xtech Disney Stitch');
  });

  it('un ID que no existe da 404 y noindex, no un 200 con la tienda', async () => {
    const res = await correr('lo-que-sea-zzzzzz');
    expect(res.codigo).toBe(404);
    expect(res.cuerpo).toContain('name="robots" content="noindex"');
  });

  it('si no se puede leer el HTML de la tienda, manda a la portada', async () => {
    montarFetch({ htmlOk: false });
    const res = await correr(SLUG_BUENO);
    expect(res.codigo).toBe(302);
    expect(res.cabeceras.location).toBe('/');
  });

  it('si la base de datos falla, la ficha se sirve igual en vez de caerse', async () => {
    montarFetch({ catalogoRompe: true });
    const res = await correr(SLUG_BUENO);
    expect(res.codigo).toBe(200);
    expect(res.cuerpo).toContain('<div id="root">');
  });
});

// Lo que Search Console marcaba como "Rastreada: actualmente sin indexar": el slug viejo de un
// producto al que le cambiaron el nombre seguia devolviendo 200 y declarandose canonico.
describe('un producto, una direccion', () => {
  it('un slug viejo redirige permanente al actual', async () => {
    const res = await correr('audifono-con-microfono-inalambrico-disney-stich-5x771');
    expect(res.codigo).toBe(301);
    expect(res.cabeceras.location).toBe(`/p/${SLUG_BUENO}`);
  });

  it('un slug inventado con un ID valido tambien redirige', async () => {
    const res = await correr('cualquier-cosa-5x771');
    expect(res.codigo).toBe(301);
    expect(res.cabeceras.location).toBe(`/p/${SLUG_BUENO}`);
  });

  it('el slug en mayusculas redirige al de siempre, en minusculas', async () => {
    const res = await correr(SLUG_BUENO.toUpperCase());
    expect(res.codigo).toBe(301);
    expect(res.cabeceras.location).toBe(`/p/${SLUG_BUENO}`);
  });

  it('la redireccion no devuelve pagina ni pide el HTML de la tienda', async () => {
    const res = await correr('viejo-5x771');
    expect(res.cuerpo).toBe('');
    const pedidos = global.fetch.mock.calls.map(([u]) => String(u));
    expect(pedidos.some((u) => u.includes('tienda.html'))).toBe(false);
  });

  it('la direccion buena no redirige: redirigirla seria un bucle', async () => {
    const res = await correr(SLUG_BUENO);
    expect(res.codigo).toBe(200);
  });

  it('un producto sin nombre vive en su sufijo a secas y tampoco rebota', async () => {
    expect((await correr('ccccc')).codigo).toBe(200);
    expect((await correr('algo-ccccc')).cabeceras.location).toBe('/p/ccccc');
  });

  it('el destino de la redireccion es a su vez una direccion que responde 200', async () => {
    const primera = await correr('nombre-viejo-wr07e');
    expect(primera.codigo).toBe(301);
    const segunda = await correr(primera.cabeceras.location.replace('/p/', ''));
    expect(segunda.codigo).toBe(200);
  });

  it('la canonica y la oferta anuncian el slug guardado, no el pedido', async () => {
    const res = await correr(SLUG_BUENO);
    expect(res.cuerpo).toContain(`href="https://mi-tienda.com/p/${SLUG_BUENO}"`);
    expect(res.cuerpo).toContain(`"url":"https://mi-tienda.com/p/${SLUG_BUENO}"`);
  });

  it('un ID inexistente sigue dando 404, no una redireccion', async () => {
    const res = await correr('viejo-nombre-999999');
    expect(res.codigo).toBe(404);
    expect(res.cabeceras.location).toBeUndefined();
  });
});
