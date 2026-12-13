import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { createRequire } from 'node:module';
import { libroDePrueba, filaDePrueba, FILAS_NORMALES } from '../_lib/xlsx-falso.js';

// La tasa del dólar: la caché y lo que pasa cuando el Banco Central no contesta.
//
// Lo que se vigila aquí es que nunca se devuelva una tasa sin fecha, que un fallo del Banco
// Central no deje al importador sin nada, y que no se baje un archivo de 350 KB en cada
// importación.

process.env.KV_REST_API_URL = 'https://kv-de-prueba.local';
process.env.KV_REST_API_TOKEN = 'token-de-prueba';

const require = createRequire(import.meta.url);
const { URL_BCRD } = require('../_lib/tasa.cjs');
const { TASA_KEY } = require('../_lib/claves.cjs');

const respuesta = () => { const r = { codigo: 0, cuerpo: null, cabeceras: {}, setHeader(k, v) { r.cabeceras[k.toLowerCase()] = v; }, status(c) { r.codigo = c; return r; }, json(o) { r.cuerpo = o; return r; }, end() { return r; } }; return r; };

// Un KV en memoria y el Banco Central de mentira, los dos sobre el mismo fetch.
function red({ guardada, bcrd = { status: 200, cuerpo: libroDePrueba(FILAS_NORMALES) } }) {
  const datos = guardada === undefined ? {} : { [TASA_KEY]: guardada };
  const bajadas = [];
  const fetchFalso = vi.fn(async (url) => {
    const u = String(url);
    if (u.includes('kv-de-prueba.local')) {
      const ruta = new URL(u).pathname.split('/');
      const accion = ruta[1];
      const clave = decodeURIComponent(ruta.slice(2).join('/'));
      if (accion === 'get') return { ok: true, json: async () => ({ result: clave in datos ? JSON.stringify(datos[clave]) : null }) };
      return { ok: true, json: async () => ({ result: 'OK' }) };
    }
    bajadas.push(u);
    if (bcrd.error) throw new Error(bcrd.error);
    const cuerpo = bcrd.cuerpo === undefined ? Buffer.alloc(0) : bcrd.cuerpo;
    return {
      ok: bcrd.status >= 200 && bcrd.status < 300,
      status: bcrd.status,
      headers: new Map([['content-length', String(cuerpo.length)]]),
      arrayBuffer: async () => cuerpo,
    };
  });
  // kvSet escribe por POST con el cuerpo en JSON; se captura para comprobar qué se guardó.
  const original = fetchFalso;
  const conEscritura = vi.fn(async (url, opciones) => {
    const u = String(url);
    if (u.includes('kv-de-prueba.local') && u.includes('/set/')) {
      const clave = decodeURIComponent(new URL(u).pathname.split('/').slice(2).join('/'));
      try { datos[clave] = JSON.parse(opciones.body); } catch { /* da igual */ }
      return { ok: true, json: async () => ({ result: 'OK' }) };
    }
    return original(url, opciones);
  });
  return { fetchFalso: conEscritura, bajadas, datos };
}

function cargar() {
  for (const ruta of Object.keys(require.cache)) if (/tasa-handler\.cjs$/.test(ruta)) delete require.cache[ruta];
  return require('./tasa-handler.cjs');
}

const fetchOriginal = global.fetch;
let errorOriginal;
beforeEach(() => { errorOriginal = console.error; console.error = vi.fn(); });
afterEach(() => { global.fetch = fetchOriginal; console.error = errorOriginal; });

const FRESCA = { venta: 60.5, compra: 60.1, fecha: '2026-12-10', fuente: 'BCRD', consultada: Date.now() - 1000 };
const RANCIA = { ...FRESCA, consultada: Date.now() - 48 * 60 * 60 * 1000 };

describe('la tasa vigente', () => {
  it('sin nada guardado la baja del Banco Central y la guarda', async () => {
    const { fetchFalso, bajadas, datos } = red({});
    global.fetch = fetchFalso;
    const t = await cargar().tasaVigente();
    expect(bajadas).toEqual([URL_BCRD]);
    expect(t.venta).toBe(62.2909);
    expect(t.fecha).toBe('2026-12-11');
    expect(datos[TASA_KEY].venta).toBe(62.2909);
    expect(datos[TASA_KEY].consultada).toBeGreaterThan(0);
  });

  // 350 KB por importación, multiplicado por cada producto que se traiga, es lo que esta
  // caché existe para no hacer.
  it('con una tasa fresca guardada no baja nada', async () => {
    const { fetchFalso, bajadas } = red({ guardada: FRESCA });
    global.fetch = fetchFalso;
    const t = await cargar().tasaVigente();
    expect(bajadas).toEqual([]);
    expect(t.venta).toBe(60.5);
  });

  it('pasadas las horas, vuelve a preguntar', async () => {
    const { fetchFalso, bajadas } = red({ guardada: RANCIA });
    global.fetch = fetchFalso;
    const t = await cargar().tasaVigente();
    expect(bajadas).toEqual([URL_BCRD]);
    expect(t.venta).toBe(62.2909);
  });

  // Lo importante: una tasa de ayer sirve para orientar un precio; quedarse sin ninguna, no.
  it('si el Banco Central falla, se queda con la última que tenía', async () => {
    for (const fallo of [{ status: 503 }, { status: 404 }, { error: 'se cayó la red' }, { status: 200, cuerpo: Buffer.from('esto no es un excel') }]) {
      const { fetchFalso, datos } = red({ guardada: RANCIA, bcrd: fallo });
      global.fetch = fetchFalso;
      const t = await cargar().tasaVigente();
      expect(t, JSON.stringify(fallo)).not.toBeNull();
      expect(t.venta, JSON.stringify(fallo)).toBe(60.5);
      expect(t.fecha, JSON.stringify(fallo)).toBe('2026-12-10');
      // Y se anota el intento, para no machacar su servidor en cada importación.
      expect(datos[TASA_KEY].consultada, JSON.stringify(fallo)).toBeGreaterThan(RANCIA.consultada);
    }
  });

  it('si falla y no había nada, devuelve null en vez de inventarse una cifra', async () => {
    const { fetchFalso } = red({ bcrd: { status: 503 } });
    global.fetch = fetchFalso;
    expect(await cargar().tasaVigente()).toBeNull();
  });

  it('un archivo enorme se corta antes de leerlo', async () => {
    const { bajarTasa, MAX_BYTES } = cargar();
    global.fetch = vi.fn(async () => ({
      ok: true, status: 200,
      headers: new Map([['content-length', String(MAX_BYTES + 1)]]),
      arrayBuffer: async () => Buffer.alloc(10),
    }));
    await expect(bajarTasa()).rejects.toThrow('BCRD_DEMASIADO_GRANDE');
  });

  it('una cifra imposible en el Excel no sustituye a la tasa buena', async () => {
    const roto = libroDePrueba([filaDePrueba(2026, 'Dic', 11, 6229, 6229)]);
    const { fetchFalso } = red({ guardada: RANCIA, bcrd: { status: 200, cuerpo: roto } });
    global.fetch = fetchFalso;
    expect((await cargar().tasaVigente()).venta).toBe(60.5);
  });
});

describe('la ruta', () => {
  it('devuelve la tasa con su fecha, y sin pedir token: es un dato público', async () => {
    const { fetchFalso } = red({ guardada: FRESCA });
    global.fetch = fetchFalso;
    const res = respuesta();
    await cargar()({ method: 'GET', headers: {}, query: { recurso: 'tasa' } }, res);
    expect(res.codigo).toBe(200);
    expect(res.cuerpo.tasa).toMatchObject({ venta: 60.5, fecha: '2026-12-10', fuente: 'BCRD' });
    expect(res.cuerpo.tasa.dias).toBeTypeOf('number');
    expect(res.cabeceras['cache-control']).toContain('max-age');
  });

  it('sin tasa ninguna responde 503, no un cero', async () => {
    const { fetchFalso } = red({ bcrd: { status: 503 } });
    global.fetch = fetchFalso;
    const res = respuesta();
    await cargar()({ method: 'GET', headers: {}, query: {} }, res);
    expect(res.codigo).toBe(503);
    expect(res.cuerpo.error).toBe('SIN_TASA');
  });

  it('solo se lee', async () => {
    const res = respuesta();
    await cargar()({ method: 'POST', headers: {}, query: {} }, res);
    expect(res.codigo).toBe(405);
  });
});

// Esta es la que avisa si el Banco Central cambia el archivo: las demás leen un Excel que
// fabricamos nosotros, y seguirían pasando. Solo corre cuando se pide, porque sale a internet.
describe.skipIf(!process.env.PROBAR_BCRD)('contra el archivo de verdad', () => {
  it('se puede bajar y leer la tasa de hoy', async () => {
    const { bajarTasa } = cargar();
    const t = await bajarTasa();
    expect(t.fecha).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    expect(t.venta).toBeGreaterThan(20);
    expect(t.venta).toBeLessThan(300);
    expect(t.venta).toBeGreaterThanOrEqual(t.compra);
  }, 30000);
});
