// La tasa del dólar, sacada de donde la publica el Banco Central.
//
// POR QUÉ HACE FALTA: hay suplidores que cotizan en dólares. Sin convertir, un costo de US$85
// con 40% de margen proponía un precio de RD$150 —la cifra en pesos de una cuenta hecha en
// dólares—, cuando el costo real son unos RD$5.300. Es el error más caro que puede cometer un
// importador, y no avisa: sale un número con pinta de número.
//
// DE DÓNDE SALE: el Banco Central no publica ninguna API. Publica un Excel,
// TASA_DOLAR_REFERENCIA_MC.xlsx, con la serie diaria desde 1991 en la hoja «Diaria» y dos
// columnas, Compra y Venta. Se usa la de VENTA, porque la operación que se está valorando es
// comprar dólares para pagarle al suplidor, y esa es la que se paga.
//
// LO QUE ESTA TASA NO ES: es la referencia del mercado que publica el Banco Central, no lo que
// cobra un banco comercial o un agente de cambio, que venden algo más caro. Por eso el panel
// enseña siempre la cifra, la fecha y de dónde salió, en vez de meterla en la cuenta y callar:
// el margen de la tienda tiene que cubrir esa diferencia, y eso lo decide quien vende.
//
// Y NUNCA SE ENSEÑA UNA TASA SIN SU FECHA. El Banco Central publica días laborables: un lunes
// por la mañana la última es la del viernes, y en Semana Santa puede tener cuatro días. Una
// tasa vieja sigue sirviendo para orientar; una tasa vieja que parece de hoy, no.

const { indiceDeZip, leerDeZip } = require('./zip.cjs');

const URL_BCRD = 'https://cdn.bancentral.gov.do/documents/estadisticas/mercado-cambiario/documents/TASA_DOLAR_REFERENCIA_MC.xlsx';
const HOJA = 'Diaria';

// Nunca se ha acercado a estos bordes: el peso estaba a 11 en 1991 y a 62 en 2026. Lo que
// atrapan es un archivo que cambió de forma —columnas movidas, cifras en otra escala— antes de
// que multiplique los precios de la tienda por mil.
const MIN_TASA = 20;
const MAX_TASA = 300;

// Cuánto se puede tardar en volver a preguntar. El Banco Central publica una vez al día.
const FRESCA_MS = 6 * 60 * 60 * 1000;
// A partir de aquí la tasa se sigue usando, pero el panel lo dice con todas las letras.
const VIEJA_DIAS = 5;

const MESES = ['Ene', 'Feb', 'Mar', 'Abr', 'May', 'Jun', 'Jul', 'Ago', 'Sep', 'Oct', 'Nov', 'Dic'];

// El primer grupo de un patrón, o cadena vacía. Lo que se lee aquí es XML que viene de fuera:
// casi ningún patrón casa siempre, y el `m && m[1]` repetido quince veces esconde el que falta.
const grupo = (texto, patron) => {
  const m = String(texto == null ? '' : texto).match(patron);
  return m && m[1] !== undefined ? m[1] : '';
};

// Las celdas de una fila, ya resueltas: Excel guarda los textos repetidos en una tabla aparte
// y en la celda deja el número de la entrada, así que `t="s"` quiere decir «esto es un índice».
function celdasDeFila(xmlFila, cadenas) {
  const salida = [];
  // El `*?` no es un adorno: con `[^>]*` codicioso, una celda vacía escrita `<c/>` se come su
  // propia barra, cree que el tag sigue abierto y se lleva por delante la celda siguiente.
  for (const m of xmlFila.matchAll(/<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)) {
    const atributos = m[1] || '';
    const dentro = m[2] || '';
    const tipo = grupo(atributos, /\bt="([^"]*)"/);
    if (tipo === 'inlineStr') {
      salida.push(grupo(dentro, /<t[^>]*>([\s\S]*?)<\/t>/));
      continue;
    }
    const v = grupo(dentro, /<v>([\s\S]*?)<\/v>/);
    salida.push(tipo === 's' ? (cadenas[Number(v)] || '') : v);
  }
  return salida;
}

const cadenasCompartidas = (xml) => [...String(xml || '').matchAll(/<si>([\s\S]*?)<\/si>/g)]
  // Un texto con trozos de formato distinto llega partido en varios <t>: se pegan.
  .map((m) => [...m[1].matchAll(/<t[^>]*>([\s\S]*?)<\/t>/g)].map((t) => t[1]).join(''));

// Año, mes y día en tres columnas, con el mes escrito en español abreviado. Se devuelve la
// fecha en ISO porque es la única forma que se ordena sola y no depende de la zona horaria.
function fechaDeFila(anio, mes, dia) {
  const a = Number(anio);
  const d = Number(dia);
  const m = MESES.indexOf(String(mes || '').trim().slice(0, 3));
  if (!Number.isInteger(a) || a < 1991 || a > 2200) return '';
  if (m < 0 || !Number.isInteger(d) || d < 1 || d > 31) return '';
  return `${a}-${String(m + 1).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
}

const tasaValida = (n) => Number.isFinite(n) && n >= MIN_TASA && n <= MAX_TASA;

// Del Excel entero a la última fila que tenga sentido.
//
// Se recorre de abajo arriba y se para en la primera fila buena: las de abajo son las nuevas, y
// al final del archivo suele haber filas vacías o una nota a pie de tabla.
function tasaDeXlsx(buf) {
  const indice = indiceDeZip(buf);
  const libro = leerDeZip(buf, indice, 'xl/workbook.xml').toString('utf8');
  const rid = grupo(libro, new RegExp(`<sheet[^>]*name="${HOJA}"[^>]*r:id="([^"]*)"`));
  if (!rid) throw new Error('SIN_HOJA_DIARIA');
  const rels = leerDeZip(buf, indice, 'xl/_rels/workbook.xml.rels').toString('utf8');
  const destino = grupo(rels, new RegExp(`<Relationship[^>]*Id="${rid}"[^>]*Target="([^"]*)"`));
  if (!destino) throw new Error('SIN_HOJA_DIARIA');

  let cadenas = [];
  try { cadenas = cadenasCompartidas(leerDeZip(buf, indice, 'xl/sharedStrings.xml').toString('utf8')); }
  catch { /* un libro sin textos repetidos es raro, pero no impide leer los números */ }

  const hoja = leerDeZip(buf, indice, `xl/${String(destino).replace(/^\/?(xl\/)?/, '')}`).toString('utf8');
  const filas = [...hoja.matchAll(/<row\b[^>]*>([\s\S]*?)<\/row>/g)];
  for (let i = filas.length - 1; i >= 0; i -= 1) {
    const c = celdasDeFila(filas[i][1], cadenas);
    const fecha = fechaDeFila(c[0], c[1], c[2]);
    const compra = Number(c[3]);
    const venta = Number(c[4]);
    if (fecha && tasaValida(compra) && tasaValida(venta)) {
      // Se redondean a cuatro decimales, que es como las publica el propio Banco Central: el
      // punto flotante devuelve 62.290900000000001 y esa cola no significa nada.
      return { fecha, compra: Math.round(compra * 1e4) / 1e4, venta: Math.round(venta * 1e4) / 1e4, fuente: 'BCRD' };
    }
  }
  throw new Error('SIN_TASA');
}

// ¿Hay que volver a preguntarle al Banco Central?
//
// Se pregunta si no hay nada guardado, si lo guardado no tiene forma de tasa, o si la última
// consulta fue hace más de seis horas. NO se pregunta por el hecho de que la tasa sea de hace
// días: en fin de semana eso es lo normal y volver a bajar 350 KB no la hace más nueva.
function hayQueRefrescar(guardada, ahora = Date.now()) {
  if (!guardada || !tasaValida(Number(guardada.venta)) || !guardada.fecha) return true;
  const consultada = Number(guardada.consultada);
  if (!Number.isFinite(consultada) || consultada > ahora + 60000) return true;
  return ahora - consultada >= FRESCA_MS;
}

// Cuántos días tiene la tasa, para que el panel pueda decirlo.
function diasDeAntiguedad(fecha, hoy) {
  const a = Date.parse(`${String(fecha || '').slice(0, 10)}T12:00:00Z`);
  const b = Date.parse(`${String(hoy || '').slice(0, 10)}T12:00:00Z`);
  if (!Number.isFinite(a) || !Number.isFinite(b)) return null;
  return Math.round((b - a) / 86400000);
}

// Lo que se le enseña a quien mira el panel. `null` cuando no hay tasa: el que llama tiene que
// tratar eso como un caso normal, no rellenar un cero.
function describirTasa(guardada, hoy) {
  if (!guardada || !tasaValida(Number(guardada.venta))) return null;
  const dias = diasDeAntiguedad(guardada.fecha, hoy);
  return {
    venta: Number(guardada.venta),
    compra: Number(guardada.compra) || 0,
    fecha: guardada.fecha,
    fuente: guardada.fuente || 'BCRD',
    dias,
    vieja: dias !== null && dias > VIEJA_DIAS,
  };
}

// De dólares a pesos. Devuelve 0 si falta algo, para que no se cuele un precio inventado.
function aPesos(monto, tasa) {
  const m = Number(monto);
  const t = Number(tasa && tasa.venta);
  if (!Number.isFinite(m) || m <= 0 || !tasaValida(t)) return 0;
  return Math.round(m * t * 100) / 100;
}

module.exports = {
  URL_BCRD, HOJA, MIN_TASA, MAX_TASA, FRESCA_MS, VIEJA_DIAS, MESES,
  tasaDeXlsx, celdasDeFila, cadenasCompartidas, fechaDeFila, tasaValida,
  hayQueRefrescar, diasDeAntiguedad, describirTasa, aPesos,
};
