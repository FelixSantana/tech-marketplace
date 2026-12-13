// Los suplidores del dueño, en el navegador.
//
// POR QUÉ ESTE ARCHIVO ES TAN CORTO comparado con api/_lib/suplidores.cjs: la validación del
// host —que no sea una IP, que no sea un nombre interno, que no lleve caracteres raros— vive
// SOLO en el servidor, y a propósito. Es una comprobación de seguridad (es lo que impide pedirle
// al servidor que descargue direcciones internas), y una comprobación de seguridad duplicada es
// una comprobación de seguridad que un día deja de coincidir.
//
// Aquí no hace falta, además, porque el host nunca lo escribe este lado: sale de la prueba del
// suplidor, y es el servidor quien lo devuelve ya limpio. Lo de aquí es solo lo que el panel
// necesita para pintar la lista y para no mandar basura al guardar.

export const MAX_SUPLIDORES = 20;
export const MAX_NOMBRE = 40;

// La moneda se elige a mano, siempre. Ver el porqué en api/_lib/suplidores.cjs.
export const MONEDAS = ['DOP', 'USD', 'EUR'];

const texto = (v, max) => String(v == null ? '' : v).trim().replace(/\s+/g, ' ').slice(0, max);

// Lee la lista de los ajustes sin juzgar los hosts: si uno no vale, el servidor lo ignorará al
// importar. Lo que sí se hace es no pintar filas sin host, que serían botones de quitar sueltos.
export function suplidoresDeAjustes(settings) {
  const lista = Array.isArray(settings && settings.suplidores) ? settings.suplidores : [];
  return lista
    .map((s) => ({
      host: texto(s && s.host, 253).toLowerCase(),
      nombre: texto(s && s.nombre, MAX_NOMBRE),
      moneda: MONEDAS.includes(String(s && s.moneda).toUpperCase()) ? String(s.moneda).toUpperCase() : MONEDAS[0],
    }))
    .filter((s) => s.host)
    .slice(0, MAX_SUPLIDORES);
}

export function limpiarSuplidores(lista) {
  const vistos = new Set();
  const salida = [];
  for (const s of suplidoresDeAjustes({ suplidores: lista })) {
    if (vistos.has(s.host)) continue;
    vistos.add(s.host);
    salida.push({ host: s.host, nombre: s.nombre || s.host, moneda: s.moneda });
  }
  return salida;
}
