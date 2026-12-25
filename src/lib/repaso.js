// Qué le falta a cada producto para estar completo de cara a Google y al comprador.
//
// El panel ya deja llenar todo esto, pero uno por uno: abrir el producto, buscar el campo,
// guardar, volver. Con veintiséis productos a medias eso es media tarde, y por eso se quedan
// a medias. Esto junta en una sola lista lo que falta, para llenarlo de corrido.
//
// Solo mira los dos campos que no se pueden deducir de nada: la descripción, que es texto que
// escribe el dueño, y el estado, que es un hecho del aparato que tiene delante. La marca no
// está aquí porque esa sí se lee del nombre (ver marcas.js).

import { NIVELES_DE_ESTADO } from './vitrina';

export const MAX_DESCRIPCION = 2000;

const vacio = (v) => !String(v == null ? '' : v).trim();
const NIVELES = new Set(NIVELES_DE_ESTADO.map((n) => n.valor));

// Un servicio no tiene estado de conservación: no es un aparato usado, es trabajo. Lo que sí
// necesita es decir en qué consiste, así que la descripción se le pide igual.
export function faltaDe(producto) {
  const p = producto || {};
  const servicio = p.esServicio === true;
  return {
    descripcion: vacio(p.description),
    estado: !servicio && !NIVELES.has(((p.estado || {}).nivel)),
  };
}

// Los productos a los que les falta algo, con qué les falta. En el orden del catálogo, para
// que el dueño los reconozca donde siempre los ve.
export function pendientesDeRepaso(productos) {
  const lista = [];
  for (const p of (Array.isArray(productos) ? productos : [])) {
    if (!p || !p.id) continue;
    const falta = faltaDe(p);
    if (falta.descripcion || falta.estado) {
      lista.push({ id: p.id, nombre: p.name || '', servicio: p.esServicio === true, falta });
    }
  }
  return lista;
}

// Cuántos faltan de cada cosa, para poder decirlo en una línea sin contar a mano.
export function cuentaDeRepaso(productos) {
  const pendientes = pendientesDeRepaso(productos);
  return {
    total: pendientes.length,
    descripcion: pendientes.filter((p) => p.falta.descripcion).length,
    estado: pendientes.filter((p) => p.falta.estado).length,
  };
}

// Lo tecleado, listo para guardar. Devuelve solo los productos que de verdad cambian: si el
// dueño llenó tres de veintiséis, se guardan tres y los otros veintitrés quedan intactos.
//
// Un campo que ya tenía valor NO se pisa, ni siquiera si el formulario trae algo: esta
// pantalla es para llenar huecos, no para reescribir lo que ya estaba bien.
export function cambiosDeRepaso(productos, tecleado) {
  const datos = tecleado || {};
  const cambios = new Map();
  for (const p of (Array.isArray(productos) ? productos : [])) {
    if (!p || !p.id) continue;
    const entrada = datos[p.id];
    if (!entrada) continue;
    const falta = faltaDe(p);
    const parche = {};

    const desc = String(entrada.descripcion == null ? '' : entrada.descripcion).trim();
    if (falta.descripcion && desc) parche.description = desc.slice(0, MAX_DESCRIPCION);

    const nivel = String(entrada.estado == null ? '' : entrada.estado).trim();
    if (falta.estado && NIVELES.has(nivel)) {
      // La nota que el dueño ya hubiera escrito se conserva: el nivel sin la nota es
      // marketing, y la nota es lo que convence (ver vitrina.js).
      parche.estado = { nivel, nota: String(((p.estado || {}).nota) || '').trim() };
    }

    if (Object.keys(parche).length) cambios.set(p.id, parche);
  }
  return cambios;
}
