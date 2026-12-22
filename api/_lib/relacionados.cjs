// Los otros productos de la misma categoria, para el pie de una ficha.
//
// POR QUE EXISTE ESTO. Una ficha servida solo enlazaba a su categoria y a la portada, asi que
// desde fuera el catalogo era una estrella: todo colgaba de la portada y nada de nada. Google
// descubrio las 50 direcciones por el mapa del sitio y dejo 50 en "Descubierta: actualmente sin
// indexar", que es lo que hace cuando una pagina no parece importarle a nadie dentro del propio
// sitio. Unos cuantos enlaces entre fichas cambian esa lectura, y de paso le dan al que esta
// mirando un monitor los otros tres monitores.
//
// Lo que se enlaza son enlaces DE VERDAD, no tarjetas que abre JavaScript: el rastreador no
// pulsa nada. Y lo pinta tanto el servidor como React, para que el visitante y el rastreador
// vean lo mismo; una lista que solo existe en el HTML servido y desaparece al montar la
// aplicacion es exactamente lo que Google llama encubrimiento.
//
// Copia de src/lib/relacionados.js. Una prueba compara las dos sobre el mismo catalogo.

const { destacadosPrimero } = require('./vitrina.cjs');

// Seis caben en dos filas de tres y en seis de una en el telefono. Mas abajo nadie llega, y
// cada enlace de mas reparte entre mas paginas la misma importancia.
const MAX_RELACIONADOS = 6;

function relacionados(producto, productos, max) {
  const tope = Number.isFinite(max) ? max : MAX_RELACIONADOS;
  const categoria = String((producto && producto.category) || '').trim();
  if (!categoria || tope <= 0) return [];
  const mismos = (productos || []).filter((p) => p
    && p.id !== (producto && producto.id)
    && String(p.category || '').trim() === categoria);
  // Los destacados primero, y dentro de cada grupo el orden del catalogo: asi la lista no
  // cambia entre una visita y la siguiente, que es lo que permite cachear el HTML.
  return destacadosPrimero(mismos).slice(0, tope);
}

module.exports = { relacionados, MAX_RELACIONADOS };
