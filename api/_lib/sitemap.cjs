// El mapa del sitio: la lista de paginas que esta tienda quiere que Google indexe.
//
// Hace falta por lo mismo que hicieron falta los enlaces en las tarjetas: las paginas /p/<slug>
// existian y nadie las enlazaba, asi que no habia forma de llegar a ellas. Los enlaces resuelven
// el camino normal; el mapa es la via directa, y ademas le dice a Google cuando cambio cada una.
//
// Se genera al vuelo desde el catalogo en vez de escribirse a mano: un producto nuevo aparece en
// el mapa sin que nadie se acuerde de añadirlo, que es justo el tipo de tarea que no se hace.

const { slugProducto } = require('./rutas.cjs');
const { categoriasDeProductos, rutaCategoria } = require('./categorias.cjs');

// Los cinco caracteres que XML no admite sueltos. Un nombre con & o con comillas —"Mouse & Pad",
// "Laptop 15\"— romperia el documento entero y Google lo descartaria completo, no solo esa linea.
const escaparXml = (v) => String(v == null ? '' : v)
  .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
  .replace(/"/g, '&quot;').replace(/'/g, '&apos;');

// Solo una fecha, sin hora: es lo que pide el formato y evita que un guardado del catalogo haga
// parecer que cambiaron los 23 productos a la vez.
function soloFecha(valor) {
  const d = new Date(valor);
  return Number.isNaN(d.getTime()) ? '' : d.toISOString().slice(0, 10);
}

function urlDe(loc, lastmod) {
  return `  <url>\n    <loc>${escaparXml(loc)}</loc>${lastmod ? `\n    <lastmod>${lastmod}</lastmod>` : ''}\n  </url>`;
}

// `base` es el origen del despliegue, sin barra final. Las URLs de un mapa tienen que ser
// absolutas y del mismo dominio que lo sirve, o Google ignora las que no cuadren.
// La fecha del producto, o NINGUNA.
//
// Antes se ponia la de hoy cuando el producto no guardaba `updatedAt` —y no lo guardaba ninguno,
// porque nada lo escribia—. El resultado era un mapa que cada dia le decia a Google que los 39
// productos habian cambiado ese mismo dia. Eso no es un dato de mas: es una señal falsa, y
// Google la castiga dejando de hacer caso al campo entero.
//
// Sin fecha, Google decide por su cuenta cuando volver, que es exactamente lo que debe pasar
// mientras no haya un dato de verdad. Los productos que se editen de ahora en adelante si lo
// traen: lo sella mergeProductEdit al guardar.
const fechaDe = (p) => soloFecha(p.updatedAt);

function construirSitemap(catalog, base, ahora = Date.now()) {
  const raiz = String(base || '').replace(/\/+$/, '');
  const todos = (catalog && Array.isArray(catalog.products) ? catalog.products : []);
  const productos = todos.filter((p) => p && p.id && p.name);
  const urls = [
    // La portada si lleva la fecha de hoy, y es verdad: se arma al vuelo con el catalogo que
    // haya en ese momento.
    urlDe(`${raiz}/`, soloFecha(ahora)),
    // Las paginas de categoria. Son las que responden a lo que la gente escribe de verdad
    // —"laptops", no un numero de modelo—, asi que van antes que las fichas.
    ...categoriasDeProductos(todos).map((c) => urlDe(`${raiz}${rutaCategoria(c.nombre)}`, soloFecha(ahora))),
    ...productos.map((p) => urlDe(`${raiz}/p/${slugProducto(p)}`, fechaDe(p))),
  ];
  return `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls.join('\n')}\n</urlset>\n`;
}

// El panel no es contenido publico y no tiene nada que hacer en un buscador. Se desaconseja
// explicitamente en vez de solo omitirlo del mapa, porque omitir no impide que lo rastreen.
//
// LA EXCEPCION DEL CATALOGO, que costo la indexacion entera de la tienda:
//
// `Disallow: /api/` tapaba tambien /api/catalog, y ese es el unico recurso sin el cual la tienda
// no se pinta. Google ejecuta JavaScript: cargaba la pagina, React vaciaba #root, pedia el
// catalogo, le salia bloqueado y dejaba en pantalla "No se pudo conectar con el catalogo". Eso
// es una pagina de error con un 200 delante, y Google tiene nombre para eso: Soft 404. Marco asi
// la portada y las doce categorias, y rechazo cada solicitud de indexacion.
//
// Lo enrevesado del caso es que por fuera todo salia bien —200, sin noindex, canonica correcta—
// porque curl no ejecuta JavaScript y veia el HTML bueno que manda el servidor. El fallo solo
// existia para quien si lo ejecuta, que es justo el que indexa.
//
// La regla mas larga gana —asi lo resuelven Google y Bing, no por orden de aparicion—, de modo
// que este Allow se impone sobre el Disallow de arriba sin abrir el resto de /api/.
//
// Lo que sigue tapado, a proposito:
//   /api/auth    el acceso al panel; no tiene nada que buscar ahi.
//   /api/evento  la telemetria. Si se abriera, cada visita de un rastreador contaria como visita
//                real y las metricas del dueño dejarian de medir personas.
function construirRobots(base) {
  const raiz = String(base || '').replace(/\/+$/, '');
  return [
    'User-agent: *',
    'Allow: /',
    'Disallow: /admin',
    'Disallow: /api/',
    '# El catálogo sí: sin él la tienda se ve vacía y Google la marca como Soft 404.',
    'Allow: /api/catalog',
    '',
    `Sitemap: ${raiz}/sitemap.xml`,
    '',
  ].join('\n');
}

module.exports = { construirSitemap, construirRobots, escaparXml };
