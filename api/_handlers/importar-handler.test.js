import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { createRequire } from 'node:module';
import Module from 'node:module';

// La acción de PROBAR un suplidor antes de guardarlo.
//
// Lo que vigila esta prueba es lo que no se ve en las funciones puras: que la puerta pida token,
// que un host que no es público no llegue nunca a la red, que probar no escriba nada, y que una
// tienda sin API de WooCommerce reciba un "no es WooCommerce" y no un "error del servidor" —que
// es lo que deja al dueño pulsando el botón sin saber qué pasa.

process.env.KV_REST_API_URL = 'https://kv-de-prueba.local';
process.env.KV_REST_API_TOKEN = 'token-de-prueba';

const require = createRequire(import.meta.url);
const { signToken } = require('../_lib/auth.cjs');

const SECRETO = 'secreto-de-prueba';
const ADMIN = { email: 'duena@tienda.com', secret: SECRETO, passwordHash: 'x' };
const conToken = () => `Bearer ${signToken({ email: ADMIN.email, exp: Date.now() + 60000 }, SECRETO)}`;

const PRODUCTO_WOO = [{
  name: 'Teclado Redragon K552',
  description: '<p>Mecánico, switches azules.</p>',
  sku: 'K552',
  prices: { price: '320000', regular_price: '320000', currency_code: 'DOP', currency_minor_unit: 2 },
  images: [{ src: 'https://latienda.example.net/foto.jpg' }],
  categories: [{ name: 'Teclados' }],
  is_in_stock: true,
}];

const respuesta = () => { const r = { codigo: 0, cuerpo: null, setHeader() {}, status(c) { r.codigo = c; return r; }, json(o) { r.cuerpo = o; return r; }, end() { return r; } }; return r; };

// Un KV en memoria y una tienda de mentira, las dos sobre el mismo fetch: el handler no
// distingue, y así se ve exactamente a qué direcciones salió.
function red({ catalogo = { settings: {}, products: [], version: 1 }, tienda, tasa }) {
  const datos = { synaptic_admin: ADMIN, synaptic_catalog: catalogo };
  if (tasa) datos.synaptic_tasa_dolar = tasa;
  const pedidas = [];
  const fetchFalso = vi.fn(async (url) => {
    const u = new URL(String(url));
    if (u.hostname === 'kv-de-prueba.local') {
      const [, accion, ...resto] = u.pathname.split('/');
      const clave = decodeURIComponent(resto.join('/'));
      if (accion === 'get') return { ok: true, json: async () => ({ result: clave in datos ? JSON.stringify(datos[clave]) : null }) };
      return { ok: true, json: async () => ({ result: 'OK' }) };
    }
    // El Banco Central no es un suplidor: se responde aparte y no cuenta como página pedida.
    if (u.hostname === 'cdn.bancentral.gov.do') return { ok: false, status: 503, headers: new Map(), arrayBuffer: async () => Buffer.alloc(0) };
    pedidas.push(String(url));
    const r = tienda ? tienda(u) : { status: 404 };
    const cuerpo = r.cuerpo === undefined ? '' : r.cuerpo;
    return {
      ok: r.status >= 200 && r.status < 300,
      status: r.status,
      headers: new Map([['content-type', r.tipo || 'application/json'], ['content-length', String(Buffer.byteLength(cuerpo))]]),
      arrayBuffer: async () => Buffer.from(cuerpo),
    };
  });
  return { fetchFalso, pedidas, datos };
}

// El DNS no se consulta de verdad: estos nombres no existen, y lo que se quiere comprobar es la
// lógica del handler, no la resolución. La comprobación de direcciones privadas tiene sus
// propias pruebas en api/_lib/importador.test.js.
function cargarHandler(ip = '93.184.216.34') {
  for (const ruta of Object.keys(require.cache)) if (/(importar|tasa)-handler\.cjs$/.test(ruta)) delete require.cache[ruta];
  const original = Module._load;
  Module._load = function (peticion, ...resto) {
    if (peticion === 'node:dns') return { promises: { lookup: async () => [{ address: ip, family: 4 }] } };
    return original.call(this, peticion, ...resto);
  };
  const handler = (() => { try { return require('./importar-handler.cjs'); } catch (e) { Module._load = original; throw e; } })();
  return async (req, res) => { try { return await handler(req, res, req.body); } finally { Module._load = original; } };
}

const pedir = async (body, opciones = {}) => {
  const { fetchFalso, pedidas, datos } = red(opciones);
  global.fetch = fetchFalso;
  const res = respuesta();
  await cargarHandler(opciones.ip)({ method: 'POST', headers: { authorization: conToken() }, body }, res);
  return { res, pedidas, datos };
};

const fetchOriginal = global.fetch;
let errorOriginal;
beforeEach(() => { errorOriginal = console.error; console.error = vi.fn(); });
afterEach(() => { global.fetch = fetchOriginal; console.error = errorOriginal; });

const storeApi = (u) => (u.pathname === '/wp-json/wc/store/v1/products'
  ? { status: 200, cuerpo: JSON.stringify(PRODUCTO_WOO) }
  : { status: 404, cuerpo: 'no' });

describe('probar un suplidor', () => {
  it('sin token no se prueba nada, ni se sale a la red', async () => {
    const { fetchFalso, pedidas } = red({});
    global.fetch = fetchFalso;
    const res = respuesta();
    await cargarHandler()({ method: 'POST', headers: {}, body: { url: 'https://latienda.example.net/producto/x/', probar: true } }, res);
    expect(res.codigo).toBe(401);
    expect(pedidas).toEqual([]);
  });

  it('devuelve el producto que encontró y la moneda que declaró la tienda', async () => {
    const { res, pedidas } = await pedir(
      { url: 'https://latienda.example.net/producto/teclado-k552/', probar: true },
      { tienda: storeApi },
    );
    expect(res.codigo).toBe(200);
    expect(res.cuerpo.host).toBe('latienda.example.net');
    expect(res.cuerpo.monedaDeLaTienda).toBe('DOP');
    expect(res.cuerpo.producto.nombre).toBe('Teclado Redragon K552');
    expect(res.cuerpo.producto.costo).toBe(3200);
    expect(res.cuerpo.producto.foto).toBe('https://latienda.example.net/foto.jpg');
    // Solo se pidió la API, y nada más: probar no copia fotos ni escribe en el catálogo.
    expect(pedidas).toEqual(['https://latienda.example.net/wp-json/wc/store/v1/products?slug=teclado-k552']);
  });

  it('acepta que peguen la dirección con www y la guarda sin él', async () => {
    const { res } = await pedir(
      { url: 'https://www.latienda.example.net/producto/teclado-k552/', probar: true },
      { tienda: storeApi },
    );
    expect(res.cuerpo.host).toBe('latienda.example.net');
  });

  // El agujero que esto cierra: pedirle al servidor que descargue la dirección de metadatos de
  // la nube, que guarda credenciales. Se corta antes de resolver nada.
  it('un host que no es un nombre público no llega a la red', async () => {
    for (const url of ['http://169.254.169.254/latest/meta-data/', 'https://127.0.0.1/producto/x/', 'https://localhost/producto/x/', 'https://caja.local/producto/x/', 'https://[::1]/x/']) {
      const { res, pedidas } = await pedir({ url, probar: true }, { tienda: storeApi });
      expect(res.codigo, url).toBe(400);
      expect(res.cuerpo.error, url).toBe('HOST_INVALIDO');
      expect(pedidas, url).toEqual([]);
    }
  });

  it('un suplidor que ya está no se agrega dos veces', async () => {
    const { res } = await pedir(
      { url: 'https://latienda.example.net/producto/x/', probar: true },
      { catalogo: { settings: { suplidores: [{ host: 'latienda.example.net', moneda: 'DOP' }] }, products: [], version: 1 }, tienda: storeApi },
    );
    expect(res.codigo).toBe(400);
    expect(res.cuerpo.error).toBe('YA_ESTA');
  });

  it('tampoco se agregan los que vienen de fábrica', async () => {
    const { res } = await pedir({ url: 'https://dataimport.com/tienda/algo/', probar: true }, { tienda: storeApi });
    expect(res.cuerpo.error).toBe('YA_ESTA');
  });

  // Una tienda que no es WooCommerce contesta la API con un 404 o con su página de siempre. Eso
  // no es un fallo: es la respuesta a la pregunta que se estaba haciendo.
  it('una tienda sin Store API lo dice con esas palabras', async () => {
    for (const r of [{ status: 404, cuerpo: 'no existe' }, { status: 200, cuerpo: '<html>una página</html>', tipo: 'text/html' }, { status: 200, cuerpo: '[]' }]) {
      const { res } = await pedir({ url: 'https://otra.example.net/producto/x/', probar: true }, { tienda: () => r });
      expect(res.codigo, JSON.stringify(r)).toBe(400);
      expect(res.cuerpo.error, JSON.stringify(r)).toBe('NO_ES_WOOCOMMERCE');
    }
  });

  it('un 403 de una protección anti-bots se explica y se dice a quién reclamar', async () => {
    const { res } = await pedir(
      { url: 'https://otra.example.net/producto/x/', probar: true },
      { tienda: () => ({ status: 403, cuerpo: 'Access denied by Imunify360' }) },
    );
    expect(res.codigo).toBe(502);
    expect(res.cuerpo.error).toBe('SUPLIDOR_NIEGA');
    expect(res.cuerpo.ayuda).toContain('otra.example.net');
  });

  it('sin dirección no se prueba', async () => {
    const { res } = await pedir({ probar: true });
    expect(res.codigo).toBe(400);
    expect(res.cuerpo.error).toBe('URL_REQUERIDA');
  });
});

describe('importar de un suplidor que cotiza en dólares', () => {
  // La fecha es de AYER, calculada al correr la prueba, y no una escrita a mano.
  //
  // Estaba fija en '2026-12-11' y la prueba se cayó sola el día 17: una tasa de más de cinco
  // días se marca como vieja (VIEJA_DIAS en tasa.cjs) y aparecía el aviso TASA_VIEJA que estas
  // comprobaciones no esperan. No se había roto nada; había pasado una semana. Una prueba que
  // caduca con el calendario falla un día cualquiera, sin relación con lo que se estuviera
  // tocando, y manda a buscar un fallo que no existe.
  const AYER = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
  const TASA = { venta: 62.2909, compra: 61.9267, fecha: AYER, fuente: 'BCRD', consultada: Date.now() - 1000 };
  const AJUSTES = { settings: { importacion: { margen: 40, redondeo: 50 } }, products: [], version: 1 };
  const URL_LS = 'https://laptopsupplyusa.com/shop/ls000810-mini-laptop-hp-probook-x360-11-g5-celeron-4gb-128ssd-986?category=2';
  const PAGINA = {
    status: 200,
    tipo: 'text/html',
    cuerpo: '<meta property="og:title" content="MINI LAPTOP HP ProBook X360 11 G5 CELERON 4GB 128SSD   "/>'
      + '<span class="oe_default_price d-none"><span class="oe_currency_value">120,00</span></span>'
      + '<span class="product-price" data-oe-type="monetary">$ <span class="oe_currency_value">85,00</span></span>',
  };

  it('convierte con la tasa guardada y propone el precio sobre los pesos', async () => {
    const { res } = await pedir({ url: URL_LS }, { catalogo: AJUSTES, tasa: TASA, tienda: () => PAGINA });
    expect(res.codigo).toBe(200);
    const p = res.cuerpo.producto;
    expect(res.cuerpo.suplidor).toBe('Laptop Supply USA');
    expect(p.nombre).toBe('MINI LAPTOP HP ProBook X360 11 G5 CELERON 4GB 128SSD');
    expect(p.costo).toBe(85);
    expect(p.moneda).toBe('USD');
    expect(p.costoLocal).toBe(5294.73);
    expect(p.precioSugerido).toBe(7450);
    expect(p.tasa).toMatchObject({ venta: 62.2909, fecha: AYER, fuente: 'BCRD' });
    expect(p.avisos).toEqual([]);
  });

  // Sin esto, US$85 con 40% de margen proponía «RD$150». El costo real son unos RD$5.300.
  it('sin tasa no propone precio y lo dice, en vez de dar uno cien veces menor', async () => {
    const { res } = await pedir({ url: URL_LS }, { catalogo: AJUSTES, tienda: () => PAGINA });
    expect(res.codigo).toBe(200);
    expect(res.cuerpo.producto.costo).toBe(85);
    expect(res.cuerpo.producto.precioSugerido).toBe(0);
    expect(res.cuerpo.producto.avisos).toContain('SIN_TASA');
  });

  // Data Import cotiza en pesos: no hay nada que convertir y no se molesta al Banco Central.
  it('un suplidor en pesos no provoca ninguna consulta de tasa', async () => {
    const { res, datos } = await pedir(
      { url: 'https://dataimport.com/tienda/teclado-k552/' },
      { catalogo: AJUSTES, tienda: storeApi },
    );
    expect(res.codigo).toBe(200);
    expect(res.cuerpo.producto.precioSugerido).toBe(4500);
    expect(res.cuerpo.producto.tasa).toBeNull();
    expect(datos.synaptic_tasa_dolar).toBeUndefined();
  });

  it('probar un suplidor nuevo también enseña el costo en pesos', async () => {
    const { res } = await pedir(
      { url: 'https://otra.example.net/producto/x/', probar: true },
      { catalogo: { settings: {}, products: [], version: 1 }, tasa: TASA, tienda: (u) => (u.pathname === '/wp-json/wc/store/v1/products'
        ? { status: 200, cuerpo: JSON.stringify([{ name: 'Laptop', prices: { price: '38999', currency_code: 'USD', currency_minor_unit: 2 } }]) }
        : { status: 404, cuerpo: 'no' }) },
    );
    expect(res.codigo).toBe(200);
    expect(res.cuerpo.producto.costo).toBe(389.99);
    expect(res.cuerpo.producto.costoLocal).toBe(24292.83);
    expect(res.cuerpo.monedaDeLaTienda).toBe('USD');
  });
});

describe('importar con un suplidor de Ajustes', () => {
  const AJUSTES = { settings: { suplidores: [{ host: 'latienda.example.net', moneda: 'DOP' }], importacion: { margen: 40, redondeo: 50 } }, products: [], version: 1 };

  it('un host guardado en Ajustes ya se puede importar', async () => {
    const { res } = await pedir({ url: 'https://latienda.example.net/producto/teclado-k552/' }, { catalogo: AJUSTES, tienda: storeApi });
    expect(res.codigo).toBe(200);
    expect(res.cuerpo.suplidor).toBe('latienda.example.net');
    expect(res.cuerpo.producto.costo).toBe(3200);
    expect(res.cuerpo.producto.precioSugerido).toBe(4500);
  });

  it('un host que no está en ninguna lista sigue sin admitirse, y se nombran los que sí', async () => {
    const { res, pedidas } = await pedir({ url: 'https://ajena.example.net/producto/x/' }, { catalogo: AJUSTES, tienda: storeApi });
    expect(res.codigo).toBe(400);
    expect(res.cuerpo.error).toBe('SUPLIDOR_NO_ADMITIDO');
    expect(res.cuerpo.message).toContain('latienda.example.net');
    expect(res.cuerpo.message).toContain('Data Import');
    expect(pedidas).toEqual([]);
  });

  // La dirección que da el buscador de Data Import. Se pierde el slug, pero el SKU basta: la
  // Store API filtra por él igual que por el slug.
  it('importa desde una dirección que solo lleva el SKU', async () => {
    const { res, pedidas } = await pedir({ url: 'https://dataimport.com/producto/?sku=60095' }, { catalogo: AJUSTES, tienda: storeApi });
    expect(res.codigo).toBe(200);
    expect(res.cuerpo.suplidor).toBe('Data Import');
    expect(res.cuerpo.producto.nombre).toBeTruthy();
    // Se preguntó por el SKU, no por un slug inventado a partir de "/producto/".
    expect(pedidas[0]).toContain('sku=60095');
    expect(pedidas[0]).not.toContain('slug=');
  });

  // El segundo muro, y el que de verdad tenía parado esto: Data Import está detrás de
  // Cloudflare y su nombre resuelve también a IPv6. La comprobación de direcciones daba por
  // privada cualquier IPv6, así que la importación moría antes de salir a la red con un "esa
  // dirección no se puede consultar". Los otros dos suplidores no tienen IPv6, y por eso el
  // fallo parecía cosa del enlace y no del servidor.
  it('un suplidor que resuelve a IPv6 pública se puede leer', async () => {
    const { res, pedidas } = await pedir(
      { url: 'https://dataimport.com/producto/?sku=60095' },
      { catalogo: AJUSTES, tienda: storeApi, ip: '2606:4700:3108::ac42:291f' },
    );
    expect(res.codigo).toBe(200);
    expect(pedidas[0]).toContain('sku=60095');
  });

  it('una IPv4 interna disfrazada de IPv6 no pasa, y no se sale a la red', async () => {
    for (const ip of ['::ffff:169.254.169.254', '64:ff9b::a9fe:a9fe', '2002:7f00:1::1', 'fd00::1']) {
      const { res, pedidas } = await pedir(
        { url: 'https://dataimport.com/producto/?sku=60095' },
        { catalogo: AJUSTES, tienda: storeApi, ip },
      );
      expect(res.cuerpo.error, ip).toBe('DESTINO_NO_PERMITIDO');
      expect(pedidas, ip).toEqual([]);
    }
  });

  // Lo que pasó de verdad: el dueño pegó una dirección de Data Import —que está en la lista
  // que tenía delante— y el panel le dijo que solo podía leer de Data Import, Omega Tech y
  // Laptop Supply USA. Un aviso que contradice la pantalla no se lee como un enlace malo.
  it('un enlace raro de un suplidor ADMITIDO no dice que el suplidor no se admite', async () => {
    const { res, pedidas } = await pedir({ url: 'https://dataimport.com/carrito/' }, { catalogo: AJUSTES, tienda: storeApi });
    expect(res.codigo).toBe(400);
    expect(res.cuerpo.error).toBe('ENLACE_NO_RECONOCIDO');
    expect(res.cuerpo.message).toContain('Data Import');
    expect(res.cuerpo.message).not.toContain('solo puedo leer');
    expect(res.cuerpo.ayuda).toContain('copia la dirección');
    // Y no se le pide nada al suplidor: no hay a dónde ir.
    expect(pedidas).toEqual([]);
  });

  // Los datos guardados no se creen: la lista se vuelve a limpiar en cada importación.
  it('un suplidor inválido metido a mano en los ajustes no sirve de llave', async () => {
    const sucio = { settings: { suplidores: [{ host: '169.254.169.254', moneda: 'DOP' }, { host: 'sin-moneda.example.net' }] }, products: [], version: 1 };
    for (const url of ['https://169.254.169.254/producto/x/', 'https://sin-moneda.example.net/producto/x/']) {
      const { res, pedidas } = await pedir({ url }, { catalogo: sucio, tienda: storeApi });
      expect(res.cuerpo.error, url).toBe('SUPLIDOR_NO_ADMITIDO');
      expect(pedidas, url).toEqual([]);
    }
  });
});
