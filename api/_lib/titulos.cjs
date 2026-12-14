// Los títulos de las páginas, para el lado del servidor.
//
// Copia de src/lib/titulos.js, por lo mismo que rutas.cjs y tienda.cjs: `src/` son módulos ES que
// compila Vite y `api/_lib/` es CommonJS que ejecuta Node en una función.
//
// Aquí la copia es la que más se nota si se desvía: el servidor escribe el <title> en el HTML y
// React lo vuelve a escribir al montar. Si las dos no dicen lo mismo, el título de la pestaña
// cambia solo medio segundo después de abrir la página. Una prueba compara las dos copias.
const { nombreDeTienda } = require('./tienda.cjs');

const LARGO_UTIL = 60;

const sinAcentos = (v) => String(v == null ? '' : v).normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();

function yaLoDice(nombre, categoria) {
  const n = sinAcentos(nombre);
  const c = sinAcentos(categoria).trim();
  if (!c) return true;
  if (n.includes(c)) return true;
  const singular = c.replace(/s$/, '');
  return singular.length >= 5 && singular !== c && n.includes(singular);
}

function tituloDePortada(settings) {
  const tienda = nombreDeTienda(settings);
  const lema = String((settings && settings.tagline) || '').trim();
  const conLema = `${tienda} — ${lema}`;
  return lema && conLema.length <= LARGO_UTIL + 15 ? conLema : `${tienda} — Catálogo`;
}

const tituloDeCategoria = (categoria, settings) => `${String(categoria || '').trim()} — ${nombreDeTienda(settings)}`;

function tituloDeProducto(producto, settings) {
  const nombre = String((producto && producto.name) || '').trim();
  const categoria = String((producto && producto.category) || '').trim();
  const base = categoria && !yaLoDice(nombre, categoria) && `${nombre} · ${categoria}`.length <= LARGO_UTIL
    ? `${nombre} · ${categoria}`
    : nombre;
  return `${base} — ${nombreDeTienda(settings)}`;
}

module.exports = { tituloDePortada, tituloDeCategoria, tituloDeProducto, LARGO_UTIL };
