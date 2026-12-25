// La portada —y la página de cada categoría— con los productos dentro del HTML.
//
// EL PROBLEMA. El HTML de la aplicación trae un <div id="root"></div> vacío: los productos los
// pinta React después de pedir el catálogo. Un rastreador que no ejecuta JavaScript —y Google en
// su primera pasada no lo hace— ve una página sin una sola palabra de lo que la tienda vende.
//
// QUE SE INYECTA, por orden de lo que más pesa en el buscador:
//
//   1. Datos estructurados. Google los lee del HTML en bruto, sin renderizar: es lo único de
//      aquí que cuenta seguro en la primera pasada. Son tres: la lista de productos (ItemList),
//      los datos del negocio (Store) y, en una categoría, la miga de pan (BreadcrumbList).
//   2. Enlaces de verdad. A cada ficha y a cada categoría. Son los que reparten autoridad y los
//      que hacen que esas páginas existan para el buscador antes de que se rastree el mapa.
//   3. El encabezado de la página: un <h1> que dice de qué trata. Sin él, la página no declara
//      su tema en ninguna parte del HTML inicial.
//   4. Título y descripción, que es lo que sale escrito en un resultado de búsqueda.
//
// LO QUE EL VISITANTE VE no cambia: React vacía #root al montar y pinta la tienda de verdad. Por
// eso lo de aquí usa las mismas clases y el mismo orden que lo de verdad —durante los dos o tres
// parpadeos que tardan en sustituirse, se parece a lo que va a quedar en vez de a una lista rota.

const { slugProducto } = require('./rutas.cjs');
const { nombreDeTienda } = require('./tienda.cjs');
const { categoriasOrdenadas, rutaCategoria, productosDeCategoria } = require('./categorias.cjs');
const { tituloDePortada, tituloDeCategoria } = require('./titulos.cjs');
const { negocioSchema, valeLaPenaPublicar } = require('./negocio-schema.cjs');
const { monedaIso } = require('./moneda.cjs');
const { condicionDe, ofertaDe, destacadosPrimero, estadoDe, TEXTO_SIN_PRECIO, precioAConsultar, esPorEncargo, plazoDeEncargo, esServicio } = require('./vitrina.cjs');

const escapar = (v) => String(v == null ? '' : v)
  .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
  .replace(/"/g, '&quot;').replace(/'/g, '&#39;');

const sinEtiquetas = (v) => String(v || '').replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim();

function recortar(texto, max) {
  const limpio = sinEtiquetas(texto);
  return limpio.length <= max ? limpio : `${limpio.slice(0, max - 1).trimEnd()}…`;
}

const tieneVariantes = (p) => Array.isArray(p.variants) && p.variants.length > 0;

function precioDesde(producto) {
  if (!tieneVariantes(producto)) return Number(producto.price) || 0;
  const precios = producto.variants.map((v) => Number(v.price) || 0);
  return precios.length ? Math.min(...precios) : 0;
}

function fotoDe(producto) {
  const fotos = Array.isArray(producto.images) ? producto.images.filter(Boolean) : [];
  const idx = typeof producto.primaryImage === 'number' && producto.primaryImage < fotos.length ? producto.primaryImage : 0;
  const elegida = fotos[idx] || fotos[0] || '';
  return /^https?:\/\//.test(elegida) ? elegida : '';
}

// Cuántos productos entran en el HTML. Un catálogo de mil dejaría una portada de varios megas
// que tarda en llegar y que el rastreador puede cortar por la mitad. Con cien hay de sobra para
// que descubra el catálogo; del resto ya se encarga el mapa del sitio.
const MAX_PRODUCTOS = 100;

// En el mismo orden que ve el visitante en "Recomendados": con los destacados delante. Si el
// HTML servido ordenara distinto, el rastreador y la persona verían catálogos diferentes.
//
// `categoria`, cuando viene, es el nombre tal cual lo escribió el dueño —no el slug—, y filtra
// exactamente igual que lo hace ProductGrid en el navegador.
function publicables(catalog, categoria) {
  const todos = (catalog && catalog.products) || [];
  const base = categoria ? productosDeCategoria(todos, categoria) : todos;
  return destacadosPrimero(base)
    .filter((p) => p && p.id && String(p.name || '').trim())
    .slice(0, MAX_PRODUCTOS);
}

// La descripción que sale bajo el título en los resultados. Se arma con lo que la tienda tiene
// escrito, nunca con texto inventado: una descripción genérica es peor que ninguna, porque
// Google la sustituye igual y mientras tanto no dice nada de este negocio.
function descripcionDePortada(catalog, categoria) {
  const s = (catalog && catalog.settings) || {};
  const nombre = nombreDeTienda(s);
  const cuantos = publicables(catalog, categoria).length;
  const cuenta = cuantos ? `${cuantos} producto${cuantos === 1 ? '' : 's'} disponible${cuantos === 1 ? '' : 's'} para pedir por WhatsApp.` : '';
  if (categoria) {
    // La categoría delante y con el nombre de la tienda detrás: así el renglón de descripción
    // repite la palabra que se buscó en lugar de hablar del negocio en general.
    return recortar([`${categoria} en ${nombre}.`, cuenta].filter(Boolean).join(' '), 160);
  }
  const lema = sinEtiquetas(s.tagline);
  return recortar([lema ? `${nombre}: ${lema}.` : `${nombre}.`, cuenta].filter(Boolean).join(' '), 160);
}

// El encabezado de la página: la misma estructura que pinta Header.jsx, con el mismo <h1>.
//
// No lleva el logo ni el buscador ni el carrito a propósito: son cosas que no dicen nada en un
// buscador, y una imagen aquí parpadearía al sustituirla React.
function encabezadoDePagina(catalog, categoria) {
  const s = (catalog && catalog.settings) || {};
  const tienda = nombreDeTienda(s);
  const titulo = categoria || tienda;
  const bajo = categoria ? tienda : sinEtiquetas(s.tagline);
  // La clase extra cuando el renglon de debajo es el nombre del negocio y no el lema: en
  // telefono el lema se calla y el nombre no. Header.jsx pinta exactamente lo mismo.
  const clase = categoria ? 'tagline tagline-tienda' : 'tagline';
  return [
    '<header class="hero"><div class="brand-row"><div class="brand"><div>',
    `<h1 class="brand-name">${escapar(titulo)}</h1>`,
    bajo ? `<div class="${clase}">${escapar(bajo)}</div>` : '',
    '</div></div></div></header>',
  ].join('');
}

// Los enlaces a las categorías, con el mismo marcado EXACTO que pinta src/components/Categorias.jsx.
//
// Que sea exacto no es manía de orden: este HTML es lo que se ve hasta que React monta. Si aquí
// faltara el contador, o el orden fuera otro, la columna se reacomodaría sola a los dos
// segundos de abrir la página y parecería que la tienda está rota.
//
// Son además la razón de que las páginas de categoría se puedan descubrir: hasta que existieron,
// el filtro era un <button> y no llevaba a ninguna parte.
function enlacesDeCategorias(catalog, categoria) {
  const productos = (catalog && catalog.products) || [];
  const cats = categoriasOrdenadas(productos);
  if (!cats.length) return '';
  const enlace = (nombre, href, cuantos) => [
    `<a class="cat${nombre === (categoria || 'Todos') ? ' active' : ''}" href="${escapar(href)}">`,
    `<span class="cat-nombre">${escapar(nombre)}</span>`,
    `<span class="cat-n">${cuantos}</span>`,
    '</a>',
  ].join('');
  const enlaces = [
    enlace('Todos', '/', productos.length),
    ...cats.map((c) => enlace(c.nombre, rutaCategoria(c.nombre), c.cuantos)),
  ];
  return `<nav class="cats" aria-label="Categorías"><span class="cats-titulo" aria-hidden="true">Categorías</span>${enlaces.join('')}</nav>`;
}

// Las tarjetas, con las mismas clases que las de verdad.
function tarjetasDePortada(catalog, categoria) {
  const moneda = escapar(((catalog && catalog.settings) || {}).currency || 'RD$');
  return publicables(catalog, categoria).map((p) => {
    const ruta = `/p/${slugProducto(p)}`;
    const foto = fotoDe(p);
    const precio = precioDesde(p).toLocaleString('es-DO');
    const desde = tieneVariantes(p) ? '<span class="price-from">desde </span>' : '';
    const oferta = ofertaDe(p, precioDesde(p));
    const estado = estadoDe(p);
    return [
      '<article class="card">',
      `<div class="img-wrap">${foto ? `<img src="${escapar(foto)}" alt="${escapar(p.name)}" loading="lazy" />` : '<span class="placeholder">Sin imagen</span>'}${estado && estado.corto ? `<span class="badge-estado estado-${escapar(estado.nivel)}">${escapar(estado.corto)}</span>` : ''}</div>`,
      '<div class="card-body">',
      // La categoría de la tarjeta NO se enlaza, aunque sería el sitio natural: la clase
      // .card-cat está en display:none en el estilo de la tienda. Un enlace que nadie puede
      // ver, puesto sólo para el buscador, es justo lo que Google llama enlace oculto. Los
      // enlaces a las categorías van en los chips de arriba, que sí se ven.
      p.category ? `<div class="card-cat">${escapar(p.category)}</div>` : '',
      `<h2 class="card-name"><a href="${escapar(ruta)}">${escapar(p.name)}</a></h2>`,
      p.description ? `<div class="card-desc">${escapar(recortar(p.description, 120))}</div>` : '',
      estado && estado.nota ? `<div class="card-estado-nota">${escapar(estado.nota)}</div>` : '',
      // El tachado tambien aqui: el HTML servido y el que pinta React tienen que enseñar lo
      // mismo, o durante el parpadeo el precio parece cambiar solo.
      (precioAConsultar(precioDesde(p))
        ? `<div class="card-price mono sin-precio">${escapar(TEXTO_SIN_PRECIO)}</div>`
        : `<div class="card-price mono">${desde}<span class="currency">${moneda}</span>${escapar(precio)}${oferta ? `<span class="precio-antes">${moneda} ${escapar(oferta.antes.toLocaleString('es-DO'))}</span>` : ''}</div>`),
      // El plazo del encargo, igual que en la tarjeta de React: si el HTML servido lo callara,
      // el dato aparecería de golpe al montar y parecería que la página cambia sola.
      plazoDeEncargo(p) ? `<div class="card-encargo">${escapar(plazoDeEncargo(p))}</div>` : '',
      '</div></article>',
    ].join('');
  }).join('');
}

// Una lista ordenada de productos con su enlace. Es el formato que Google entiende para una
// pagina de catalogo, y lo lee del HTML en bruto sin tener que renderizar nada.
function listaEstructurada(catalog, base, categoria) {
  const productos = publicables(catalog, categoria);
  if (!productos.length) return null;
  const moneda = monedaIso(((catalog && catalog.settings) || {}).currency);
  return {
    '@context': 'https://schema.org',
    '@type': 'ItemList',
    ...(categoria ? { name: categoria } : {}),
    numberOfItems: productos.length,
    itemListElement: productos.map((p, i) => ({
      '@type': 'ListItem',
      position: i + 1,
      item: {
        // Un servicio se declara Service tambien aqui: si la lista de la portada dijera
        // Product y su ficha dijera Service, Google se quedaria con la contradiccion.
        '@type': esServicio(p) ? 'Service' : 'Product',
        name: sinEtiquetas(p.name),
        url: `${base}/p/${slugProducto(p)}`,
        ...(fotoDe(p) ? { image: fotoDe(p) } : {}),
        ...(esServicio(p) || !condicionDe(p) ? {} : { itemCondition: condicionDe(p) }),
        // Sin precio puesto no se declara oferta ninguna. Un Product con price 0 lo marca
        // Google como error, y en el peor caso lo anuncia como gratis en los resultados de
        // compras. Mejor un producto sin oferta que una oferta mentirosa.
        // Sin moneda tampoco se declara oferta. Antes se publicaba el precio a secas cuando el
        // simbolo no era un codigo ISO —y "RD$" nunca lo es—, de modo que los 42 productos de
        // la portada salian con `price` y sin `priceCurrency`. Eso no es una oferta incompleta:
        // es una oferta invalida, y asi las marco Google en Fichas de comerciantes.
        ...(precioAConsultar(precioDesde(p)) || !moneda ? {} : { offers: {
          '@type': 'Offer',
          price: precioDesde(p),
          priceCurrency: moneda,
          // Por encargo no es "en stock": se consigue. BackOrder es justo eso en el
          // vocabulario de Google, y decirlo evita prometer una entrega inmediata. Un servicio
          // no tiene existencias de ninguna de las dos clases, asi que no declara ninguna.
          ...(esServicio(p) ? {} : { availability: esPorEncargo(p) ? 'https://schema.org/BackOrder' : 'https://schema.org/InStock' }),
        } }),
      },
    })),
  };
}

// La miga de pan: Inicio › Laptops. Es lo que Google enseña encima del título de un resultado en
// lugar de la URL cruda, y lo que le dice que esta página cuelga de la portada.
const migaDeCategoria = (categoria, base) => ({
  '@context': 'https://schema.org',
  '@type': 'BreadcrumbList',
  itemListElement: [
    { '@type': 'ListItem', position: 1, name: 'Inicio', item: `${base}/` },
    { '@type': 'ListItem', position: 2, name: categoria, item: `${base}${rutaCategoria(categoria)}` },
  ],
});

const bloqueLd = (dato) => `<script type="application/ld+json">${JSON.stringify(dato).replace(/</g, '\\u003c')}</script>`;

const ROOT_VACIO = /<div id="root"><\/div>/;

// Las etiquetas del head que trae el HTML del build, para quitarlas antes de poner las de verdad.
//
// El build las resuelve con la variable TIENDA_NOMBRE del proyecto, que se lee al COMPILAR; el
// nombre que el dueño escribe en Ajustes vive en la base de datos y solo se lee al EJECUTAR. Por
// eso se sustituyen: si no, una tienda que se renombra sigue anunciando el nombre viejo, y la
// página de una categoría anunciaría el título de la portada.
const QUITAR = [
  /<title>[\s\S]*?<\/title>\r?\n?/i,
  /[ \t]*<meta name="description"[^>]*>\r?\n?/i,
  /[ \t]*<link rel="canonical"[^>]*>\r?\n?/i,
  /[ \t]*<meta property="og:(?:url|title|description)"[^>]*>\r?\n?/gi,
  /[ \t]*<meta name="twitter:(?:title|description)"[^>]*>\r?\n?/gi,
];

// Devuelve el HTML tal cual si no encuentra donde inyectar. La portada tiene que seguir
// sirviendose pase lo que pase: una tienda sin SEO vende, una tienda caida no.
function inyectarPortada(html, { catalog, base, categoria = '' }) {
  if (!ROOT_VACIO.test(html)) return html;

  const settings = (catalog && catalog.settings) || {};
  const url = categoria ? `${base}${rutaCategoria(categoria)}` : `${base}/`;
  const titulo = categoria ? tituloDeCategoria(categoria, settings) : tituloDePortada(settings);
  const descripcion = descripcionDePortada(catalog, categoria);
  const lista = listaEstructurada(catalog, base, categoria);

  const cabeza = [
    `<title>${escapar(titulo)}</title>`,
    `<meta name="description" content="${escapar(descripcion)}" />`,
    `<link rel="canonical" href="${escapar(url)}" />`,
    `<meta property="og:url" content="${escapar(url)}" />`,
    `<meta property="og:title" content="${escapar(titulo)}" />`,
    `<meta property="og:description" content="${escapar(descripcion)}" />`,
    `<meta name="twitter:title" content="${escapar(titulo)}" />`,
    `<meta name="twitter:description" content="${escapar(descripcion)}" />`,
    lista ? bloqueLd(lista) : '',
    // Los datos del negocio: nombre, telefono, direccion y horario. Es lo que alimenta la ficha
    // lateral de una busqueda local, y se inyectaba desde el navegador hasta que `/` paso por
    // una funcion. Solo en la portada: en una categoria el tema es la categoria, y repetir el
    // negocio en cada una de las doce diluye en vez de sumar.
    !categoria && valeLaPenaPublicar(settings) ? bloqueLd(negocioSchema(settings, base, (catalog && catalog.products) || [])) : '',
    categoria ? bloqueLd(migaDeCategoria(categoria, base)) : '',
  ].filter(Boolean).join('\n    ');

  // El contenido va DENTRO de #root a proposito: React lo vacia al montar, asi que el visitante
  // nunca ve las dos versiones a la vez.
  const tarjetas = tarjetasDePortada(catalog, categoria);
  // Las categorías van DENTRO de <main>, junto a la rejilla y dentro del mismo .catalogo, porque
  // ahora son una columna a su lado y no una franja por encima. Misma estructura que arma
  // App.jsx: si no coincidiera, la página daría un salto al montar React.
  const catalogo = [
    enlacesDeCategorias(catalog, categoria),
    tarjetas ? `<div class="catalogo-cuerpo"><div class="grid">${tarjetas}</div></div>` : '',
  ].filter(Boolean).join('');
  const cuerpo = [
    encabezadoDePagina(catalog, categoria),
    catalogo ? `<main><div class="catalogo">${catalogo}</div></main>` : '',
  ].filter(Boolean).join('');

  const conCuerpo = html.replace(ROOT_VACIO, `<div id="root">${cuerpo}</div>`);
  const limpio = QUITAR.reduce((acc, re) => acc.replace(re, ''), conCuerpo);
  return limpio.replace('</head>', `  ${cabeza}\n  </head>`);
}

module.exports = {
  inyectarPortada, descripcionDePortada, tarjetasDePortada, listaEstructurada,
  encabezadoDePagina, enlacesDeCategorias, migaDeCategoria, publicables,
  MAX_PRODUCTOS, escapar,
};
