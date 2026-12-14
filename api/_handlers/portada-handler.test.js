import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { createRequire } from 'node:module';

// La portada y las paginas de categoria salen de la misma funcion, por la reescritura de
// vercel.json: /c/<slug> entra aqui con ?categoria=<slug>. Comparten funcion porque el plan
// Hobby de Vercel admite doce por despliegue y esta tienda va por once.
//
// ESTA FUNCION ESTA EN EL CAMINO DE TODAS LAS VISITAS, asi que lo que se vigila aqui es sobre
// todo que no pueda devolver un error: una tienda sin SEO vende, una tienda caida no.

process.env.KV_REST_API_URL = 'https://kv-de-prueba.local';
process.env.KV_REST_API_TOKEN = 'token-de-prueba';

const require = createRequire(import.meta.url);
const handler = require('./portada-handler.cjs');

const HTML = '<!doctype html><html lang="es"><head><title>Mi tienda</title></head><body><div id="root"></div></body></html>';

const CATALOGO = {
  settings: { storeName: 'Synaptic Tech', currency: 'RD$' },
  products: [
    { id: 'p_1_aaaaaa', name: 'Dell Latitude 3190', price: 12500, category: 'Laptops' },
    { id: 'p_2_bbbbbb', name: 'Mouse Logitech', price: 700, category: 'Mouse' },
  ],
};

const peticion = (categoria) => ({
  method: 'GET',
  query: categoria === undefined ? {} : { categoria },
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

// Dos fetch distintos salen de este manejador: el del HTML de la aplicacion, al propio
// despliegue, y el del catalogo, a la base de datos. Se distinguen por la direccion.
function montarFetch({ htmlOk = true, catalogo = CATALOGO } = {}) {
  global.fetch = vi.fn(async (url) => {
    if (String(url).includes('tienda.html')) {
      return htmlOk ? { ok: true, status: 200, text: async () => HTML } : { ok: false, status: 500, text: async () => '' };
    }
    return { ok: true, json: async () => ({ result: catalogo === null ? null : JSON.stringify(catalogo) }) };
  });
}

beforeEach(() => montarFetch());
afterEach(() => { global.fetch = fetchOriginal; });

const correr = async (req) => { const res = respuesta(); await handler(req, res); return res; };

describe('la portada', () => {
  it('sirve el HTML con los productos dentro', async () => {
    const res = await correr(peticion());
    expect(res.codigo).toBe(200);
    expect(res.cabeceras['content-type']).toMatch(/^text\/html/);
    expect(res.cuerpo).toContain('Dell Latitude 3190');
    expect(res.cuerpo).toContain('<h1 class="brand-name">Synaptic Tech</h1>');
  });

  it('con el dominio de quien pregunta en la canónica', async () => {
    // Una tienda que no sepa su propio dominio le daria a Google el de otra.
    const res = await correr(peticion());
    expect(res.cuerpo).toContain('<link rel="canonical" href="https://mi-tienda.com/" />');
  });
});

describe('la página de una categoría', () => {
  it('filtra el catálogo y se anuncia como esa categoría', async () => {
    const res = await correr(peticion('laptops'));
    expect(res.codigo).toBe(200);
    expect(res.cuerpo).toContain('<h1 class="brand-name">Laptops</h1>');
    expect(res.cuerpo).toContain('Dell Latitude 3190');
    expect(res.cuerpo).not.toContain('Mouse Logitech');
  });

  it('resuelve el nombre real a partir del slug', async () => {
    const res = await correr(peticion('mouse'));
    expect(res.cuerpo).toContain('<h1 class="brand-name">Mouse</h1>');
  });

  // Un 200 con el catalogo entero dentro es un "404 blando": Google indexa la direccion como si
  // fuera buena y la tienda acumula direcciones fantasma que compiten con las de verdad.
  it('una categoría que no existe da 404 de verdad y pide que no la indexen', async () => {
    const res = await correr(peticion('televisores'));
    expect(res.codigo).toBe(404);
    expect(res.cuerpo).toContain('<meta name="robots" content="noindex" />');
  });

  it('pero el visitante sigue viendo el catálogo, no una página en blanco', async () => {
    const res = await correr(peticion('televisores'));
    expect(res.cuerpo).toContain('Dell Latitude 3190');
  });

  it('un 404 se guarda poco tiempo en el borde', async () => {
    const res = await correr(peticion('televisores'));
    expect(res.cabeceras['cache-control']).toContain('s-maxage=30');
  });
});

describe('cuando algo falla, la tienda sigue abierta', () => {
  it('sin el HTML de la aplicación redirige al archivo estático', async () => {
    montarFetch({ htmlOk: false });
    const res = await correr(peticion());
    expect(res.codigo).toBe(302);
    expect(res.cabeceras.location).toBe('/tienda.html');
  });

  it('sin catálogo sirve el HTML sin tocar, en vez de un error', async () => {
    montarFetch({ catalogo: null });
    const res = await correr(peticion());
    expect(res.codigo).toBe(200);
    expect(res.cuerpo).toBe(HTML);
  });

  it('con la base de datos rota tampoco devuelve un error', async () => {
    global.fetch = vi.fn(async (url) => {
      if (String(url).includes('tienda.html')) return { ok: true, status: 200, text: async () => HTML };
      throw new Error('kv caido');
    });
    const res = await correr(peticion('laptops'));
    expect(res.codigo).toBe(200);
    expect(res.cuerpo).toBe(HTML);
  });
});
