// Los títulos de las páginas: el renglón azul de un resultado de Google y el nombre de la
// pestaña del navegador.
//
// POR QUE ESTÁN AQUÍ Y NO ESCRITOS EN CADA SITIO. Los pone el servidor en el HTML y los vuelve a
// poner React al montar. Si las dos mitades no dijeran exactamente lo mismo, el título cambiaría
// solo medio segundo después de abrir la página —y lo que Google guarda no tiene por qué ser lo
// que el visitante ve—. Hay un espejo en api/_lib/titulos.cjs y una prueba que los compara.
//
// EL HUECO QUE TAPAN. "Dell Latitude 3190 — Synaptic Tech" no contiene ninguna de las palabras
// que la gente escribe de verdad: nadie busca un número de modelo que no conoce, busca "laptop".
// La categoría del producto es esa palabra, y ya estaba guardada.
import { nombreDeTienda } from './tienda';

// Hasta aquí llega lo que Google enseña en un resultado; a partir de ahí lo corta él. No se
// recorta el nombre del producto —un nombre con "…" en mitad se lee peor que uno cortado por el
// buscador—, pero sí se deja de añadir lo que no vaya a caber.
export const LARGO_UTIL = 60;

const sinAcentos = (v) => String(v == null ? '' : v).normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();

// ¿El nombre del producto ya dice la categoría? "Laptop HP ProBook" en la categoría "Laptops" no
// necesita que se le pegue "Laptops" detrás. Se compara también sin la -s final, que es como se
// escriben casi todas las categorías en plural; solo si lo que queda sigue siendo una palabra
// larga, para no buscar trozos de tres letras dentro de cualquier nombre.
function yaLoDice(nombre, categoria) {
  const n = sinAcentos(nombre);
  const c = sinAcentos(categoria).trim();
  if (!c) return true;
  if (n.includes(c)) return true;
  const singular = c.replace(/s$/, '');
  return singular.length >= 5 && singular !== c && n.includes(singular);
}

// La portada. El lema dice de qué va la tienda mucho mejor que la palabra "Catálogo", que no
// aporta nada a nadie; cuando no hay lema se queda como estaba.
export function tituloDePortada(settings) {
  const tienda = nombreDeTienda(settings);
  const lema = String((settings && settings.tagline) || '').trim();
  const conLema = `${tienda} — ${lema}`;
  return lema && conLema.length <= LARGO_UTIL + 15 ? conLema : `${tienda} — Catálogo`;
}

// La página de una categoría. La categoría va primero a propósito: es la palabra que se buscó.
export const tituloDeCategoria = (categoria, settings) => `${String(categoria || '').trim()} — ${nombreDeTienda(settings)}`;

export function tituloDeProducto(producto, settings) {
  const nombre = String((producto && producto.name) || '').trim();
  const categoria = String((producto && producto.category) || '').trim();
  const base = categoria && !yaLoDice(nombre, categoria) && `${nombre} · ${categoria}`.length <= LARGO_UTIL
    ? `${nombre} · ${categoria}`
    : nombre;
  return `${base} — ${nombreDeTienda(settings)}`;
}
