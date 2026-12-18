// Direcciones propias por categoría: /c/<nombre-en-guiones>
//
// POR QUE EXISTEN. Las categorías ya se podían filtrar con los botones de arriba, pero ese
// filtro vivía solo en la memoria del navegador: no había ninguna dirección que enseñara
// "las laptops de esta tienda". Eso cuesta por dos lados.
//
//   - Nadie puede mandar por WhatsApp "mira las laptops". Tenía que mandar la portada entera
//     y decir de palabra que tocara el botón.
//   - La gente no busca "Dell Latitude 3190": busca "laptops baratas en Santo Domingo". Esa
//     búsqueda no tiene a qué página parecerse en esta tienda. La portada habla de los 39
//     productos a la vez y una ficha habla de uno solo; la página que falta es la del medio.
//
// A DIFERENCIA DE LOS PRODUCTOS, la categoría no tiene id: es el texto que el dueño escribió
// en el campo "Categoría" del producto. Así que el slug ES el identificador, y renombrar una
// categoría rompe su enlace. Es asumible —renombrar una categoría es raro, y pasa a tener la
// dirección que le toca— pero por eso se busca con tolerancia: primero por slug exacto y
// después comparando sin acentos ni mayúsculas, que cubre "Monitores" vs "monitores".
const sinAcentos = (v) => String(v == null ? '' : v).normalize('NFD').replace(/[̀-ͯ]/g, '');

// Tope de la parte del nombre en la URL. Una categoría no debería llegar ni cerca, pero el
// campo es texto libre: sin tope, un descuido del dueño escribe una URL de mil caracteres.
export const MAX_SLUG = 40;

export function slugCategoria(nombre) {
  return sinAcentos(nombre).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, MAX_SLUG).replace(/-+$/, '');
}

export const rutaCategoria = (nombre) => `/c/${slugCategoria(nombre)}`;

// Las categorías que de verdad tienen algo que enseñar, con cuántos productos cada una.
//
// EN EL ORDEN EN QUE APARECEN EN EL CATÁLOGO, que es el mismo que usan los botones de la
// tienda. Si esto ordenara alfabéticamente, el HTML que sirve el servidor y el que pinta React
// enseñarían las categorías en distinto orden y parecería que la página se reacomoda sola.
//
// Se descarta la que deja el slug vacío: una categoría llamada "???" no puede tener dirección.
export function categoriasDeProductos(products) {
  const cuenta = new Map();
  (Array.isArray(products) ? products : []).forEach((p) => {
    const nombre = String((p && p.category) || '').trim();
    if (!nombre || !slugCategoria(nombre)) return;
    const previo = cuenta.get(nombre);
    if (previo) previo.cuantos += 1;
    else cuenta.set(nombre, { nombre, slug: slugCategoria(nombre), cuantos: 1 });
  });
  return Array.from(cuenta.values());
}

// Las mismas, ordenadas para la columna de la tienda: primero la que más productos tiene.
//
// El orden de aparición en el catálogo no significa nada para quien visita la tienda. Por
// cantidad sí: arriba queda lo que de verdad hay, y las categorías de un solo producto caen al
// final, que es donde estorban menos.
//
// El desempate alfabético NO es un adorno. Sin él, cuatro categorías de un producto quedarían
// en el orden en que estén guardadas, y ese orden cambia cada vez que se edita el catálogo: los
// enlaces bailarían de sitio entre una visita y la siguiente. Además, el servidor y React tienen
// que ordenar idéntico o la página se reacomoda sola al montar.
export function categoriasOrdenadas(products) {
  return categoriasDeProductos(products)
    .slice()
    .sort((a, b) => b.cuantos - a.cuantos || a.nombre.localeCompare(b.nombre, 'es'));
}

// Devuelve el nombre tal cual lo escribió el dueño, que es con el que hay que comparar
// `producto.category`, o null si esa categoría no existe en este catálogo.
export function buscarCategoria(products, slug) {
  const limpio = String(slug || '').replace(/^\/?c\//, '').replace(/[?#].*$/, '');
  if (!limpio) return null;
  const pedido = slugCategoria(limpio);
  if (!pedido) return null;
  const todas = categoriasDeProductos(products);
  const exacta = todas.find((c) => c.slug === pedido);
  return exacta ? exacta.nombre : null;
}

export const productosDeCategoria = (products, nombre) =>
  (Array.isArray(products) ? products : []).filter((p) => p && String(p.category || '').trim() === nombre);
