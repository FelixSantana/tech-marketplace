// Un lector de ZIP del tamaño justo para abrir un .xlsx.
//
// POR QUÉ ESTO Y NO UNA LIBRERÍA: hace falta leer UNA cifra de un Excel que publica el Banco
// Central. La librería de referencia para eso pesa megas, lee cien formatos que no se usan y
// arrastra su propio historial de avisos de seguridad. Esto son sesenta líneas que solo saben
// hacer lo que hace falta, y el código que se lee entero es código que se puede revisar.
//
// Un .xlsx es un ZIP con XML dentro, y Node ya trae el inflador. Lo único que falta es recorrer
// el directorio central, que es lo de aquí.
//
// EL ARCHIVO VIENE DE FUERA, así que todo lleva tope: cuántos miembros, cuánto ocupa cada uno
// descomprimido y cuánto suma el total. Un ZIP de 300 KB puede descomprimirse en gigas si está
// hecho para eso (una «bomba zip»), y una función de Vercel que se queda sin memoria no devuelve
// un error bonito: se muere.

const { inflateRawSync } = require('node:zlib');

const MAX_MIEMBROS = 200;
const MAX_SALIDA = 24 * 1024 * 1024;   // lo que puede ocupar UN miembro ya descomprimido
const FIN_CENTRAL = 0x06054b50;
const CABECERA_CENTRAL = 0x02014b50;
const CABECERA_LOCAL = 0x04034b50;

// El directorio central está al final del archivo, detrás de un comentario de longitud variable
// que puede ocupar hasta 65.535 bytes. Por eso se busca hacia atrás en vez de saltar a un sitio.
function finDelDirectorio(buf) {
  const minimo = Math.max(0, buf.length - 22 - 65535);
  for (let i = buf.length - 22; i >= minimo; i -= 1) {
    if (buf.readUInt32LE(i) === FIN_CENTRAL) return i;
  }
  return -1;
}

// Devuelve un Map de nombre -> dónde está y cómo está guardado. No descomprime nada todavía:
// un .xlsx trae veinte hojas y aquí interesa una.
function indiceDeZip(buf) {
  if (!Buffer.isBuffer(buf) || buf.length < 22) throw new Error('ZIP_INVALIDO');
  const fin = finDelDirectorio(buf);
  if (fin < 0) throw new Error('ZIP_INVALIDO');
  const total = buf.readUInt16LE(fin + 10);
  if (total > MAX_MIEMBROS) throw new Error('ZIP_INVALIDO');
  let p = buf.readUInt32LE(fin + 16);
  const indice = new Map();
  for (let i = 0; i < total; i += 1) {
    if (p + 46 > buf.length || buf.readUInt32LE(p) !== CABECERA_CENTRAL) throw new Error('ZIP_INVALIDO');
    const metodo = buf.readUInt16LE(p + 10);
    const comprimido = buf.readUInt32LE(p + 20);
    const nLen = buf.readUInt16LE(p + 28);
    const eLen = buf.readUInt16LE(p + 30);
    const cLen = buf.readUInt16LE(p + 32);
    const desplaz = buf.readUInt32LE(p + 42);
    const nombre = buf.toString('utf8', p + 46, p + 46 + nLen);
    indice.set(nombre, { metodo, comprimido, desplaz });
    p += 46 + nLen + eLen + cLen;
  }
  return indice;
}

function leerDeZip(buf, indice, nombre) {
  const e = indice.get(nombre);
  if (!e) throw new Error('ZIP_SIN_MIEMBRO');
  const p = e.desplaz;
  if (p + 30 > buf.length || buf.readUInt32LE(p) !== CABECERA_LOCAL) throw new Error('ZIP_INVALIDO');
  // Los tamaños de la cabecera local pueden venir a cero (se escriben después, en el
  // descriptor); los buenos son los del directorio central, que es de donde vienen.
  const nLen = buf.readUInt16LE(p + 26);
  const eLen = buf.readUInt16LE(p + 28);
  const inicio = p + 30 + nLen + eLen;
  if (inicio + e.comprimido > buf.length) throw new Error('ZIP_INVALIDO');
  const datos = buf.subarray(inicio, inicio + e.comprimido);
  if (e.metodo === 0) return datos;                 // guardado sin comprimir
  if (e.metodo !== 8) throw new Error('ZIP_METODO');  // solo deflate, que es lo que usa Excel
  try {
    return inflateRawSync(datos, { maxOutputLength: MAX_SALIDA });
  } catch { throw new Error('ZIP_INVALIDO'); }
}

module.exports = { indiceDeZip, leerDeZip, MAX_MIEMBROS, MAX_SALIDA };
