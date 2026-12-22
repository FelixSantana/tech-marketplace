// El HTML de la tienda no se llama index.html: ver scripts/panel.mjs. Una prueba comprueba
// que este nombre y el del build siguen siendo el mismo.
const ARCHIVO_TIENDA = 'tienda.html';
const { kvGet, kvConfigured } = require('../_lib/kv.cjs');
const { inyectarMetaProducto } = require('../_lib/producto-html.cjs');
const { CATALOG_KEY } = require('../_lib/claves.cjs');
const { slugProducto, sufijoDeId } = require('../_lib/rutas.cjs');

const recortarSlug = (slug) => String(slug || '').replace(/^\/?p\//, '').replace(/[?#].*$/, '');
// Para BUSCAR el producto da igual como venga escrito; para decidir si la direccion es LA suya,
// no: /p/Audifonos-5x771 y /p/audifonos-5x771 son dos direcciones distintas para Google.
const limpiarSlug = (slug) => recortarSlug(slug).toLowerCase();

function buscarProducto(products, slug) {
  const limpio = limpiarSlug(slug);
  if (!limpio) return null;
  const sufijo = limpio.split('-').pop();
  return (products || []).find((p) => sufijoDeId(p.id) === sufijo) || null;
}

// Sirve la pagina de un producto: el mismo HTML de la aplicacion, pero con las etiquetas del
// producto inyectadas para que WhatsApp y Google muestren su foto, nombre y precio.
module.exports = async function handler(req, res) {
  const host = req.headers['x-forwarded-host'] || req.headers.host || '';
  const proto = req.headers['x-forwarded-proto'] || (host.startsWith('localhost') ? 'http' : 'https');
  const base = `${proto}://${host}`;
  const slug = String((req.query && req.query.slug) || '').trim();

  // El catalogo se lee ANTES del HTML porque de el depende si esta pagina existe siquiera.
  // Un fallo aqui no tumba la ficha: se sigue sin el, igual que antes.
  let catalog = null;
  if (kvConfigured()) {
    try {
      catalog = (await kvGet(CATALOG_KEY)) || {};
    } catch (e) {
      console.error('producto: no se pudo leer el catalogo', e);
    }
  }
  const producto = catalog ? buscarProducto(catalog.products, slug) : null;

  // UN PRODUCTO, UNA DIRECCION. La ficha se resuelve por el sufijo del ID y el resto del slug
  // no se mira, asi que /p/lo-que-sea-5x771 devolvia la misma pagina con 200 y se declaraba
  // canonica a si misma. Dos consecuencias, las dos malas:
  //
  //   - Cada vez que el dueño corrige el nombre de un producto, la direccion vieja sigue viva.
  //     Google ve dos paginas identicas que se declaran distintas y reparte entre las dos lo
  //     que deberia ir a una. En Search Console salen como "Rastreada: actualmente sin indexar".
  //   - Cualquiera puede inventarse el texto del enlace que comparte.
  //
  // Con la redireccion permanente la direccion vieja deja de competir y le pasa a la nueva lo
  // que hubiera acumulado. Un ID que no existe sigue dando 404; eso no se toca.
  if (producto) {
    const actual = slugProducto(producto);
    if (recortarSlug(slug) !== actual) {
      res.statusCode = 301;
      res.setHeader('Location', `/p/${actual}`);
      // Mas cache que la ficha: el nombre de un producto cambia mucho menos que su precio.
      res.setHeader('Cache-Control', 'public, max-age=0, s-maxage=600, stale-while-revalidate=86400');
      return res.end();
    }
  }

  let html;
  try {
    // El HTML de la aplicacion lo sirve el propio despliegue, con los nombres de archivo ya
    // resueltos por el build. Pedirlo evita tener que empaquetarlo dentro de la funcion.
    const r = await fetch(`${base}/${ARCHIVO_TIENDA}`, { headers: { 'x-shell-request': '1' } });
    if (!r.ok) throw new Error(`${ARCHIVO_TIENDA} respondio ${r.status}`);
    html = await r.text();
  } catch (e) {
    console.error(`producto: no se pudo leer ${ARCHIVO_TIENDA}`, e);
    res.statusCode = 302;
    res.setHeader('Location', '/');
    return res.end();
  }

  res.setHeader('Content-Type', 'text/html; charset=utf-8');
  // Poco cache: el precio y el stock cambian, y la vista previa debe seguirlos.
  res.setHeader('Cache-Control', 'public, max-age=0, s-maxage=60, stale-while-revalidate=300');

  if (!catalog) return res.end(html);
  try {
    // Producto que no existe: 404 DE VERDAD, no un 200 con la portada dentro.
    //
    // Antes se devolvia 200 y la aplicacion enseñaba el catalogo. Para una persona daba igual,
    // pero para Google eso es un "404 blando": indexa la direccion como si fuera una pagina
    // buena y la tienda acumula direcciones fantasma que compiten con las de verdad. Pasa en
    // cuanto se borra un producto que alguien habia compartido por WhatsApp.
    //
    // Se sigue devolviendo la aplicacion entera para que el visitante vea el catalogo en vez de
    // una pagina de error en blanco: solo cambian el codigo y el noindex, que es lo que leen
    // los rastreadores. La canonica ya apuntaba a la portada y se queda igual.
    if (!producto) {
      res.statusCode = 404;
      res.setHeader('Cache-Control', 'public, max-age=0, s-maxage=30');
      return res.end(html.replace('</head>', '<meta name="robots" content="noindex" />\n</head>'));
    }
    // La ruta sale del slug GUARDADO, no del pedido: la canonica, offers.url y la miga de pan
    // tienen que anunciar siempre la misma direccion, pase lo que pase por la barra.
    return res.end(inyectarMetaProducto(html, { producto, settings: catalog.settings || {}, base, ruta: `/p/${slugProducto(producto)}`, productos: catalog.products }));
  } catch (e) {
    console.error('producto: fallo al inyectar', e);
    return res.end(html);
  }
};
