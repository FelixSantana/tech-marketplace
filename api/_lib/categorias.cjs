// Las direcciones por categoría, para el lado del servidor: /c/<nombre-en-guiones>
//
// Copia de src/lib/categorias.js, por lo mismo que rutas.cjs y tienda.cjs: `src/` son módulos
// ES que Vite compila para el navegador y `api/_lib/` es CommonJS que ejecuta Node dentro de
// una función. No comparten resolución de módulos.
//
// Aquí la copia importa tanto como en rutas.cjs: el mapa del sitio anuncia estas direcciones y
// la portada las resuelve. Si las dos mitades dejaran de generar el mismo texto, el mapa le
// daría a Google doce direcciones que al abrirse no encuentran su categoría. Una prueba compara
// las dos copias sobre los mismos nombres.
const sinAcentos = (v) => String(v == null ? '' : v).normalize('NFD').replace(/[̀-ͯ]/g, '');

const MAX_SLUG = 40;

function slugCategoria(nombre) {
  return sinAcentos(nombre).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, MAX_SLUG).replace(/-+$/, '');
}

const rutaCategoria = (nombre) => `/c/${slugCategoria(nombre)}`;

function categoriasDeProductos(products) {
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

// Espejo de categoriasOrdenadas de src/lib/categorias.js. Las razones del orden y del desempate
// estan escritas alli; aqui basta con saber que los dos tienen que dar exactamente la misma
// lista, o la pagina se reacomoda sola cuando React releva al HTML del servidor.
function categoriasOrdenadas(products) {
  return categoriasDeProductos(products)
    .slice()
    .sort((a, b) => b.cuantos - a.cuantos || a.nombre.localeCompare(b.nombre, 'es'));
}

function buscarCategoria(products, slug) {
  const limpio = String(slug || '').replace(/^\/?c\//, '').replace(/[?#].*$/, '');
  if (!limpio) return null;
  const pedido = slugCategoria(limpio);
  if (!pedido) return null;
  const exacta = categoriasDeProductos(products).find((c) => c.slug === pedido);
  return exacta ? exacta.nombre : null;
}

const productosDeCategoria = (products, nombre) =>
  (Array.isArray(products) ? products : []).filter((p) => p && String(p.category || '').trim() === nombre);

module.exports = { slugCategoria, rutaCategoria, categoriasDeProductos, categoriasOrdenadas, buscarCategoria, productosDeCategoria, MAX_SLUG };
