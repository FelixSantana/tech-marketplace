// El HTML de la tienda no se llama index.html: ver scripts/panel.mjs. Una prueba comprueba
// que este nombre y el del build siguen siendo el mismo.
const ARCHIVO_TIENDA = 'tienda.html';
const { kvGet, kvConfigured } = require('../_lib/kv.cjs');
const { inyectarPortada } = require('../_lib/portada-html.cjs');
const { buscarCategoria } = require('../_lib/categorias.cjs');
const { CATALOG_KEY } = require('../_lib/claves.cjs');

// Sirve la portada con los productos ya dentro del HTML, para que un rastreador que no ejecuta
// JavaScript vea de que va esta tienda. El por que esta en portada-html.cjs.
//
// TAMBIEN SIRVE /c/<categoria>, por la reescritura de vercel.json. Esa pagina es la misma portada
// con el catalogo filtrado, asi que compartir funcion es lo natural; y ademas no habria otra
// opcion: el plan Hobby de Vercel admite doce funciones por despliegue y esta tienda va por
// once. Al pasarse, el despliegue deja de salir en silencio mientras produccion sigue sirviendo
// el anterior —ya paso una vez, y por eso robots.txt y sitemap.xml comparten api/seo—.
//
// ESTA FUNCION ESTA EN EL CAMINO DE TODAS LAS VISITAS. Es la unica de la tienda de la que eso
// se puede decir, asi que cada paso tiene su salida: si no se puede leer el HTML se redirige al
// archivo estatico, y si falla cualquier otra cosa se sirve el HTML sin tocar. Lo que NUNCA
// puede pasar es devolver un error: una tienda sin SEO vende, una tienda caida no.
module.exports = async function handler(req, res) {
  const host = req.headers['x-forwarded-host'] || req.headers.host || '';
  const proto = req.headers['x-forwarded-proto'] || (String(host).startsWith('localhost') ? 'http' : 'https');
  const base = `${proto}://${String(host).split(',')[0].trim()}`;

  let html;
  try {
    // El HTML lo sirve el propio despliegue, con los nombres de archivo ya resueltos por el
    // build. Pedirlo evita tener que empaquetarlo dentro de la funcion. Mismo camino que usa la
    // ficha de producto.
    const r = await fetch(`${base}/${ARCHIVO_TIENDA}`, { headers: { 'x-shell-request': '1' } });
    if (!r.ok) throw new Error(`${ARCHIVO_TIENDA} respondio ${r.status}`);
    html = await r.text();
  } catch (e) {
    console.error(`portada: no se pudo leer ${ARCHIVO_TIENDA}`, e);
    // Al archivo estatico, que es exactamente lo que se servia antes de que esto existiera.
    res.statusCode = 302;
    res.setHeader('Location', `/${ARCHIVO_TIENDA}`);
    return res.end();
  }

  res.setHeader('Content-Type', 'text/html; charset=utf-8');
  // Cache corto en el borde: el catalogo cambia y la portada debe seguirlo, pero asi la gran
  // mayoria de las visitas no llega siquiera a ejecutar esta funcion.
  res.setHeader('Cache-Control', 'public, max-age=0, s-maxage=60, stale-while-revalidate=300');

  if (!kvConfigured()) return res.end(html);

  try {
    const catalog = await kvGet(CATALOG_KEY);
    if (!catalog) return res.end(html);

    const pedida = String((req.query && req.query.categoria) || '').trim();
    if (!pedida) return res.end(inyectarPortada(html, { catalog, base }));

    // Categoria que no existe: 404 DE VERDAD, por lo mismo que en la ficha de producto. Un 200
    // con el catalogo entero dentro es un "404 blando": Google indexa la direccion como si
    // fuera buena y la tienda acumula direcciones fantasma que compiten con las de verdad. Pasa
    // en cuanto el dueño renombra una categoria y alguien abre el enlace viejo.
    //
    // Se sigue devolviendo la aplicacion entera para que el visitante vea el catalogo en vez de
    // una pagina en blanco: solo cambian el codigo y el noindex, que es lo que leen los
    // rastreadores. La aplicacion, al montar, ya se encarga de volver a la portada.
    const categoria = buscarCategoria(catalog.products, pedida);
    if (!categoria) {
      res.statusCode = 404;
      res.setHeader('Cache-Control', 'public, max-age=0, s-maxage=30');
      return res.end(inyectarPortada(html, { catalog, base }).replace('</head>', '<meta name="robots" content="noindex" />\n</head>'));
    }
    return res.end(inyectarPortada(html, { catalog, base, categoria }));
  } catch (e) {
    console.error('portada: no se pudo inyectar el catalogo', e);
    return res.end(html);
  }
};
