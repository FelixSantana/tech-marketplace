import { describe, it, expect, afterEach } from 'vitest';
import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';

// EL CONTRATO CON @vercel/blob, SUJETO POR UNA PRUEBA.
//
// Las fotos de los productos, el logo y los comprobantes de pago viven en el almacen de Vercel,
// y todo eso pasa por tres funciones: put, del y get. El paquete salto de la 2.x a la 3.x para
// quitar de encima cuatro avisos de seguridad altos (zod, por la cadena @vercel/oidc), y un
// salto de version mayor puede cambiar una firma sin que nadie se entere hasta que un dueño
// intenta subir una foto.
//
// Esto no habla con Vercel: intercepta fetch —la 3.0.1 ya usa el nativo, dejo de traerse
// undici— y mira que `put` pida lo mismo que pedia antes. Si una version futura cambia la
// forma de la peticion o lo que devuelve, se entera esta prueba y no el dueño de la tienda.

const require = createRequire(import.meta.url);
const { put, del, get } = require('@vercel/blob');
// El paquete no deja pedir su propio package.json por `exports`, asi que se busca a partir de
// donde esta su codigo.
const RUTA = require.resolve('@vercel/blob').replace(/\/dist\/.*$/, '/package.json');

const fetchOriginal = globalThis.fetch;
afterEach(() => { globalThis.fetch = fetchOriginal; });

const RESPUESTA = {
  url: 'https://ejemplo.public.blob.vercel-storage.com/logo/abc.png',
  downloadUrl: 'https://ejemplo.public.blob.vercel-storage.com/logo/abc.png?download=1',
  pathname: 'logo/abc.png',
  contentType: 'image/png',
  contentDisposition: 'inline',
};

function interceptar() {
  const pedidos = [];
  globalThis.fetch = async (url, op = {}) => {
    pedidos.push({ url: String(url), metodo: op.method || 'GET', cabeceras: Object.fromEntries(new Headers(op.headers || {})) });
    return new Response(JSON.stringify(RESPUESTA), { status: 200, headers: { 'content-type': 'application/json' } });
  };
  return pedidos;
}

const TOKEN = 'vercel_blob_rw_AAAAAAAAAAAAAAAA_bbbbbbbbbbbbbbbbbbbbbbbbbbbbbb';

describe('el contrato con @vercel/blob', () => {
  it('exporta las tres funciones que usa la tienda', () => {
    expect(typeof put).toBe('function');
    expect(typeof del).toBe('function');
    expect(typeof get).toBe('function');
  });

  it('esta en la 3.x, que es la que no arrastra el zod con el aviso alto', () => {
    const version = JSON.parse(readFileSync(RUTA, 'utf8')).version;
    expect(Number(version.split('.')[0])).toBeGreaterThanOrEqual(3);
  });

  it('put manda las mismas opciones que le pasa la tienda', async () => {
    const pedidos = interceptar();
    await put('logo/prueba.png', Buffer.from('PNG falso'), {
      access: 'public', contentType: 'image/png', addRandomSuffix: true, cacheControlMaxAge: 31536000, token: TOKEN,
    });
    expect(pedidos).toHaveLength(1);
    const [p] = pedidos;
    expect(p.metodo).toBe('PUT');
    expect(p.cabeceras.authorization).toBe(`Bearer ${TOKEN}`);
    expect(p.cabeceras['x-content-type']).toBe('image/png');
    expect(p.cabeceras['x-add-random-suffix']).toBe('1');
    expect(p.cabeceras['x-cache-control-max-age']).toBe('31536000');
  });

  it('y devuelve la url y la ruta, que es lo que la tienda guarda en el catalogo', async () => {
    interceptar();
    const r = await put('logo/prueba.png', Buffer.from('x'), { access: 'public', token: TOKEN });
    expect(r.url).toBe(RESPUESTA.url);
    expect(r.pathname).toBe('logo/abc.png');
    expect(r.contentType).toBe('image/png');
  });

  // Sin sufijo aleatorio, subir dos veces el mismo nombre pisa la foto anterior. La tienda lo
  // usa para no pisar nada, asi que la opcion tiene que seguir viajando.
  it('sin sufijo aleatorio tampoco lo manda por su cuenta', async () => {
    const pedidos = interceptar();
    await put('logo/prueba.png', Buffer.from('x'), { access: 'public', addRandomSuffix: false, token: TOKEN });
    expect(pedidos[0].cabeceras['x-add-random-suffix']).toBe('0');
  });
});
