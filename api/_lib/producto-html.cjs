// Inyecta en el HTML las etiquetas del producto para que WhatsApp, Facebook y Google muestren
// su foto, su nombre y su precio al compartir el enlace. WhatsApp no ejecuta JavaScript, asi
// que esto tiene que venir resuelto desde el servidor.
//
// Y TAMBIEN EL CUERPO DE LA PAGINA. Durante un tiempo esto solo escribia etiquetas del <head>:
// la ficha salia con el <div id="root"> vacio, 5 KB contra los 45 de la portada. Para WhatsApp
// bastaba —lee el head y se va—, pero para Google no: la pagina de un producto no contenia ni
// su nombre, ni su precio, ni su descripcion, ni un solo encabezado. Lo unico que la salvaba era
// que Google volviera despues a ejecutar el JavaScript, que es la pasada lenta y la que no
// siempre llega. La portada si traia sus tarjetas desde el primer dia; las fichas, que son las
// que tienen algo concreto que ofrecer a una busqueda, no.
//
// Lo que se inyecta usa las mismas clases que ProductDetail.jsx, por lo mismo que en la portada:
// React vacia #root al montar, y durante los parpadeos que tarda se parece a lo que va a quedar.

const { nombreDeTienda } = require('./tienda.cjs');
const { tituloDeProducto } = require('./titulos.cjs');
const { rutaCategoria } = require('./categorias.cjs');
const { monedaIso } = require('./moneda.cjs');
const { envioSchema, devolucionSchema } = require('./politicas.cjs');
const { negocioSchema } = require('./negocio-schema.cjs');

// La tienda que presta el servicio. Es el mismo Store que la portada publica de si misma: una
// sola fuente para "quien somos", en vez de un resumen a medias escrito aparte.
function proveedorDeServicio(settings, base, productos) {
  const { '@context': _fuera, ...tienda } = negocioSchema(settings, `${base}/`, productos);
  return tienda;
}
const { condicionDe, estadoDe, ofertaDe, TEXTO_SIN_PRECIO, precioAConsultar, esPorEncargo, plazoDeEncargo, esServicio } = require('./vitrina.cjs');
const { identificadoresSchema } = require('./identificadores.cjs');
const { relacionados } = require('./relacionados.cjs');
const { slugProducto } = require('./rutas.cjs');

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
  return Math.min(...producto.variants.map((v) => Number(v.price) || 0));
}

function stockTotal(producto) {
  if (tieneVariantes(producto)) return producto.variants.reduce((s, v) => s + Math.max(0, Math.floor(Number(v.stockQty) || 0)), 0);
  const n = Number(producto.stockQty);
  return Number.isFinite(n) ? Math.max(0, n) : 999;
}

// Una foto incrustada (data:) no sirve como og:image: hay que dar una URL que el rastreador
// pueda descargar. Mientras las fotos vivan dentro del catalogo, se usa la imagen de la tienda.
//
// El respaldo es /og.jpg, no el archivo /og-image.jpg: esa ruta la sirve api/og y devuelve la
// imagen derivada del logo del dueño. Asi un producto sin foto se comparte con la marca de SU
// tienda, no con la de Synaptic.
function imagenDe(producto, base) {
  const fotos = Array.isArray(producto.images) ? producto.images : [];
  const idx = typeof producto.primaryImage === 'number' && producto.primaryImage < fotos.length ? producto.primaryImage : 0;
  const elegida = fotos[idx] || fotos[0] || '';
  return /^https?:\/\//.test(elegida) ? elegida : `${base}/og.jpg`;
}

function descripcionDe(producto, settings) {
  const moneda = settings.currency || 'RD$';
  // Sin precio puesto, la vista previa de WhatsApp no promete una cifra que no existe.
  const precio = precioAConsultar(precioDesde(producto)) ? TEXTO_SIN_PRECIO : `${moneda} ${precioDesde(producto).toLocaleString('es-DO')}`;
  const desde = tieneVariantes(producto) ? 'desde ' : '';
  const garantia = producto.warranty ? ` Garantía: ${producto.warranty}.` : '';
  const detalle = producto.description ? ` ${recortar(producto.description, 110)}` : '';
  // El plazo entra en la vista previa: para algo por encargo es el dato que decide.
  const encargo = esPorEncargo(producto) ? ` ${plazoDeEncargo(producto)}.` : '';
  return recortar(`${desde}${precio}.${garantia}${encargo}${detalle} Pídelo por WhatsApp.`, 200);
}

// La miga de pan: Inicio › Laptops › Dell Latitude 3190. Es lo que Google enseña encima del
// titulo en lugar de la URL cruda, y lo que le dice de donde cuelga esta pagina.
function migaDeProducto(producto, base, url) {
  const trozos = [{ '@type': 'ListItem', position: 1, name: 'Inicio', item: `${base}/` }];
  const categoria = String(producto.category || '').trim();
  if (categoria) trozos.push({ '@type': 'ListItem', position: 2, name: categoria, item: `${base}${rutaCategoria(categoria)}` });
  trozos.push({ '@type': 'ListItem', position: trozos.length + 1, name: producto.name, item: url });
  return { '@context': 'https://schema.org', '@type': 'BreadcrumbList', itemListElement: trozos };
}

// El cuerpo de la ficha, con las mismas clases que ProductDetail.jsx y en el mismo orden.
//
// Lleva la vuelta a la portada y a su categoria como enlaces de verdad —no hay otra forma de
// salir de aqui en el HTML servido—, y no lleva ni el carrusel ni los botones: una imagen
// parpadearia al sustituirla React, y un boton que todavia no hace nada es peor que ninguno.
// La lista de abajo, con las mismas clases que el bloque de ProductDetail.jsx. Son enlaces
// normales: el rastreador los sigue y el visitante tambien, aunque al montar React se los
// quede y los abra sin recargar.
function relacionadosDeProducto(producto, productos, settings) {
  const otros = relacionados(producto, productos);
  if (!otros.length) return '';
  const moneda = settings.currency || 'RD$';
  const enlaces = otros.map((p) => {
    const precio = precioDesde(p);
    const etiqueta = precioAConsultar(precio) ? TEXTO_SIN_PRECIO : `${moneda} ${precio.toLocaleString('es-DO')}`;
    return `<a class="relacionado" href="/p/${escapar(slugProducto(p))}"><span class="relacionado-nombre">${escapar(p.name)}</span><span class="relacionado-precio mono">${escapar(etiqueta)}</span></a>`;
  }).join('');
  return `<div class="relacionados"><h2 class="relacionados-titulo">Más en ${escapar(String(producto.category || '').trim())}</h2><div class="relacionados-lista">${enlaces}</div></div>`;
}

function cuerpoDeProducto(producto, settings, foto, productos) {
  const moneda = settings.currency || 'RD$';
  const precio = precioDesde(producto);
  const sinPrecio = precioAConsultar(precio);
  const desde = tieneVariantes(producto) ? '<span class="price-from">desde </span>' : '';
  const oferta = sinPrecio ? null : ofertaDe(producto, precio);
  const estado = estadoDe(producto);
  const categoria = String(producto.category || '').trim();

  return [
    '<div class="overlay"><div class="panel detail-panel"><div class="detail-carousel">',
    foto ? `<img src="${escapar(foto)}" alt="${escapar(producto.name)}" />` : '<div class="placeholder">Sin imagen</div>',
    '</div><div class="detail-body">',
    categoria ? `<div class="detail-cat"><a href="${escapar(rutaCategoria(categoria))}">${escapar(categoria)}</a></div>` : '',
    `<h1 class="detail-name">${escapar(producto.name)}</h1>`,
    `<div class="detail-desc">${producto.description ? escapar(sinEtiquetas(producto.description)) : 'Sin descripción.'}</div>`,
    estado && estado.nota ? `<div class="detail-estado estado-${escapar(estado.nivel || 'sin-nivel')}">${escapar(estado.nota)}</div>` : '',
    producto.warranty ? `<div class="card-warranty detail-warranty">Garantía: ${escapar(producto.warranty)}</div>` : '',
    sinPrecio
      ? `<div class="detail-price mono sin-precio">${escapar(TEXTO_SIN_PRECIO)}</div>`
      : `<div class="detail-price mono">${desde}${escapar(moneda)} ${escapar(precio.toLocaleString('es-DO'))}${oferta ? `<span class="precio-antes">${escapar(moneda)} ${escapar(oferta.antes.toLocaleString('es-DO'))}</span>` : ''}</div>`,
    esPorEncargo(producto) ? `<div class="detail-stock">${escapar(plazoDeEncargo(producto))}</div>` : '',
    relacionadosDeProducto(producto, productos, settings),
    `<p class="detail-volver"><a href="/">Ver todo el catálogo de ${escapar(nombreDeTienda(settings))}</a></p>`,
    '</div></div></div>',
  ].filter(Boolean).join('');
}

const ROOT_VACIO = /<div id="root"><\/div>/;

function inyectarMetaProducto(html, { producto, settings, base, ruta, productos }) {
  const url = `${base}${ruta}`;
  const titulo = tituloDeProducto(producto, settings);
  const descripcion = descripcionDe(producto, settings);
  const imagen = imagenDe(producto, base);
  const disponible = stockTotal(producto) > 0;
  const moneda = monedaIso((settings || {}).currency);

  const servicio = esServicio(producto);
  const envio = servicio ? [] : envioSchema(settings);
  const devolucion = servicio ? null : devolucionSchema(settings);

  // La oferta es lo unico que un producto y un servicio declaran igual: cuanto cuesta y donde
  // se pide. Lo demas cambia, y por eso se arma aparte.
  //
  // Sin precio puesto no se declara oferta: un Product con price 0 lo marca Google como error
  // y, en el peor caso, lo anuncia como gratis en los resultados de compras.
  // Sin moneda tampoco. Salia escrita a mano como 'DOP': correcto en esta tienda y en ninguna
  // otra, porque una copia vendida a quien cobre en dolares habria publicado pesos dominicanos.
  const oferta = precioAConsultar(precioDesde(producto)) || !moneda ? null : {
    '@type': 'Offer', url,
    priceCurrency: moneda,
    price: precioDesde(producto),
    // Un servicio no tiene ni condicion ni existencias. "Nuevo" no quiere decir nada de un
    // mantenimiento de laptop, "InStock" tampoco, y "OutOfStock" al bajar el inventario a cero
    // diria que ya no se hacen reparaciones.
    ...(servicio ? {} : {
      // La condicion va TAMBIEN dentro de la oferta. Schema.org la admite en los dos sitios,
      // pero la documentacion de fichas de comerciantes —la que decide si el producto entra en
      // los resultados de compras— la lee de aqui. Repetirla no cuesta nada; faltar, si.
      ...(condicionDe(producto) ? { itemCondition: condicionDe(producto) } : {}),
      availability: esPorEncargo(producto)
        ? 'https://schema.org/BackOrder'
        : (disponible ? 'https://schema.org/InStock' : 'https://schema.org/OutOfStock'),
      // Cuanto cuesta que llegue y que pasa si lo devuelven. Los dos salen de lo que el dueño
      // tiene puesto en Ajustes, y mientras no lo ponga no sale nada: ver politicas.cjs.
      //
      // Un servicio no lleva ninguno de los dos. Un mantenimiento de laptop no se envia por
      // zonas ni se devuelve en siete dias, y declararlo seria prometer algo que no existe.
      ...(envio.length ? { shippingDetails: envio.length === 1 ? envio[0] : envio } : {}),
      ...(devolucion ? { hasMerchantReturnPolicy: devolucion } : {}),
    }),
  };

  const comun = {
    '@context': 'https://schema.org/',
    name: producto.name,
    ...(producto.description ? { description: sinEtiquetas(producto.description) } : {}),
    ...(/^https?:\/\//.test(imagen) ? { image: [imagen] } : {}),
  };

  // Un servicio no lleva codigo de barras, ni condicion, ni existencias: esos tres campos no
  // existen en `Service` y declararlos seria decir algo que no es. Lo que si lleva, y un
  // `Product` no, es QUIEN lo presta.
  const jsonLd = servicio
    ? {
      ...comun,
      '@type': 'Service',
      ...(producto.category ? { serviceType: producto.category } : {}),
      // QUIEN lo presta, con todo lo que la tienda tiene puesto, no solo el nombre.
      //
      // Antes era `{ name, url }` y nada mas. Google lee este bloque como una empresa local y
      // pedia la direccion, el telefono y la imagen, que la tienda YA tiene guardados en
      // Ajustes: se estaban callando por no reutilizar lo que negocio-schema.cjs ya construye
      // para la portada. Dos sitios diciendo quien es la tienda, y uno de los dos a medias.
      //
      // Importa mas de lo que parece en esta tienda: la devolucion se declara "en tienda", asi
      // que decir donde esta esa tienda es parte de la promesa.
      //
      // El @context se quita porque este bloque va DENTRO de otro que ya lo lleva.
      provider: proveedorDeServicio(settings, base, productos),
      ...(oferta ? { offers: oferta } : {}),
    }
    : {
      ...comun,
      '@type': 'Product',
      ...(producto.category ? { category: producto.category } : {}),
      // Marca, modelo, codigo de barras y SKU. Solo salen los que el dueño lleno de verdad: ver
      // identificadores.cjs, donde esta explicado por que un GTIN inventado es peor que ninguno.
      ...identificadoresSchema(producto),
      // El estado del equipo, en el vocabulario que Google entiende. En una tienda de usados es
      // de lo mas util que se le puede decir, y solo se afirma cuando el dueño lo declaro: dar
      // "nuevo" por defecto aqui seria mentir donde mas caro sale.
      ...(condicionDe(producto) ? { itemCondition: condicionDe(producto) } : {}),
      ...(oferta ? { offers: oferta } : {}),
    };

  const etiquetas = [
    `<title>${escapar(titulo)}</title>`,
    `<meta name="description" content="${escapar(descripcion)}" />`,
    `<link rel="canonical" href="${escapar(url)}" />`,
    // og:type "product" es para cosas que se compran y se envian. Un mantenimiento de laptop
    // no lo es, y Facebook le pediria disponibilidad y estado igual que Google.
    `<meta property="og:type" content="${servicio ? 'website' : 'product'}" />`,
    `<meta property="og:site_name" content="${escapar(nombreDeTienda(settings))}" />`,
    `<meta property="og:locale" content="es_DO" />`,
    `<meta property="og:url" content="${escapar(url)}" />`,
    `<meta property="og:title" content="${escapar(titulo)}" />`,
    `<meta property="og:description" content="${escapar(descripcion)}" />`,
    `<meta property="og:image" content="${escapar(imagen)}" />`,
    `<meta property="og:image:secure_url" content="${escapar(imagen)}" />`,
    `<meta property="og:image:alt" content="${escapar(producto.name)}" />`,
    ...(precioAConsultar(precioDesde(producto)) || !moneda ? [] : [
      `<meta property="product:price:amount" content="${precioDesde(producto)}" />`,
      `<meta property="product:price:currency" content="${escapar(moneda)}" />`,
    ]),
    ...(servicio ? [] : [`<meta property="product:availability" content="${esPorEncargo(producto) ? 'available for order' : (disponible ? 'in stock' : 'out of stock')}" />`]),
    `<meta name="twitter:card" content="summary_large_image" />`,
    `<meta name="twitter:title" content="${escapar(titulo)}" />`,
    `<meta name="twitter:description" content="${escapar(descripcion)}" />`,
    `<meta name="twitter:image" content="${escapar(imagen)}" />`,
    `<script type="application/ld+json">${JSON.stringify(jsonLd).replace(/</g, '\\u003c')}</script>`,
    `<script type="application/ld+json">${JSON.stringify(migaDeProducto(producto, base, url)).replace(/</g, '\\u003c')}</script>`,
  ].join('\n    ');

  // Se quitan las etiquetas de la portada para no duplicarlas, y se ponen las del producto.
  const limpio = html
    .replace(/<title>[\s\S]*?<\/title>/i, '')
    .replace(/[ \t]*<meta (?:property="og:|name="twitter:|name="description")[\s\S]*?\/>\r?\n?/gi, '')
    .replace(/[ \t]*<link rel="canonical"[\s\S]*?\/>\r?\n?/gi, '');

  const conCabeza = limpio.replace('</head>', `  ${etiquetas}\n  </head>`);

  // El cuerpo va DENTRO de #root, igual que en la portada: React lo vacia al montar, asi que el
  // visitante nunca ve las dos versiones a la vez. La foto que se usa es la misma de og:image,
  // salvo cuando esa es el respaldo /og.jpg —ahi no se pinta ninguna, porque el logo de la
  // tienda en el hueco de la foto del producto confunde mas de lo que ayuda.
  if (!ROOT_VACIO.test(conCabeza)) return conCabeza;
  const propia = imagen === `${base}/og.jpg` ? '' : imagen;
  return conCabeza.replace(ROOT_VACIO, `<div id="root">${cuerpoDeProducto(producto, settings, propia, productos)}</div>`);
}

module.exports = { inyectarMetaProducto, descripcionDe, imagenDe, precioDesde, stockTotal, cuerpoDeProducto, migaDeProducto, escapar };
