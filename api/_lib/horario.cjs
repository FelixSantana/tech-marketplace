// Copia de src/lib/horario.js, por lo mismo que negocio-schema.cjs: `src/` son modulos ES y
// `api/_lib/` es CommonJS. Una prueba compara las dos copias sobre los mismos horarios.
// Entender el horario que el dueño escribió a mano, para poder declararlo en el lenguaje de
// schema.org.
//
// EL COMENTARIO QUE ESTO SUSTITUYE decía: "es texto libre que escribe el dueño: no se puede
// convertir sin adivinar. Se publica tal cual en openingHours, que admite texto". La primera
// mitad es cierta y la segunda no. `openingHours` espera "Mo-Sa 09:00-18:00"; "Lun a Sáb -
// 09:00 am a 06:00 pm" no lo entiende ningún buscador, así que lo que se estaba publicando era
// un campo estructurado lleno de texto que nadie lee. Eso no es ser prudente: es ruido.
//
// Lo que sí es prudente: interpretarlo cuando se puede, y cuando no, NO publicar nada. El
// horario sigue viéndose tal cual lo escribió en el pie de la tienda, que es donde lo lee una
// persona; aquí solo se decide qué se le declara a una máquina.
//
// NO SE ADIVINA. "9:00 a 6:00", sin am ni pm, cerraría antes de abrir. Se podría suponer que
// las 6 son de la tarde, y acertaríamos casi siempre — pero "casi siempre" es justo lo que
// este archivo no hace. Sale vacío y el panel se lo dice al dueño para que lo escriba claro.

// Los días en el orden de la semana, con las formas en que la gente los escribe. Las
// abreviaturas de una sola letra quedan fuera a propósito: una "s" suelta casa con cualquier
// cosa, y un falso positivo aquí publica un horario equivocado.
const DIAS = [
  { nombre: 'Monday', alias: ['lunes', 'lun'] },
  { nombre: 'Tuesday', alias: ['martes', 'mar'] },
  { nombre: 'Wednesday', alias: ['miercoles', 'mierc', 'mie'] },
  { nombre: 'Thursday', alias: ['jueves', 'jue'] },
  { nombre: 'Friday', alias: ['viernes', 'vie'] },
  { nombre: 'Saturday', alias: ['sabado', 'sab'] },
  { nombre: 'Sunday', alias: ['domingo', 'dom'] },
];

const TODOS = /\b(todos los dias|toda la semana|lunes a domingo|los 7 dias|los siete dias)\b/;
const CERRADO = /\bcerrad[oa]s?\b/;

const sinTildes = (s) => String(s == null ? '' : s).normalize('NFD').replace(/[\u0300-\u036f]/g, '');
const normal = (s) => sinTildes(s).toLowerCase().trim();

// Las alternativas largas van primero para que "lunes" no case como "lun" y deje "es" suelto.
const ALIAS = DIAS.flatMap((d, i) => d.alias.map((a) => ({ a, i }))).sort((x, y) => y.a.length - x.a.length);
const RE_DIA = new RegExp(`\\b(${ALIAS.map((x) => x.a).join('|')})\\b`, 'g');
const RE_HORA = /(\d{1,2})(?::(\d{2}))?\s*(a\.?\s?m\.?|p\.?\s?m\.?)?/g;

const dosCifras = (n) => String(n).padStart(2, '0');

// Los días que nombra el texto, en orden de semana y sin repetir. Devuelve también dónde
// empieza y acaba la parte de días, para poder mirar qué los separa.
function diasDe(texto) {
  const vistos = [];
  let desde = -1;
  let hasta = -1;
  for (const m of texto.matchAll(RE_DIA)) {
    const encontrado = ALIAS.find((x) => x.a === m[1]);
    if (!encontrado) continue;
    if (desde < 0) desde = m.index;
    hasta = m.index + m[1].length;
    if (!vistos.includes(encontrado.i)) vistos.push(encontrado.i);
  }
  return { indices: vistos, desde, hasta };
}

// Una hora del día, o -1 si no es una hora. Devuelve minutos desde medianoche para poder
// comparar la apertura con el cierre.
function minutosDe(hora, minuto, marca) {
  let h = Number(hora);
  const m = minuto === undefined ? 0 : Number(minuto);
  if (!Number.isInteger(h) || !Number.isInteger(m) || m > 59) return -1;
  const tarde = marca && marca.replace(/[\s.]/g, '').startsWith('p');
  const mañana = marca && marca.replace(/[\s.]/g, '').startsWith('a');
  if (tarde || mañana) {
    if (h < 1 || h > 12) return -1;
    if (tarde && h < 12) h += 12;
    if (mañana && h === 12) h = 0;
  } else if (h > 23) return -1;
  return h * 60 + m;
}

const comoReloj = (min) => `${dosCifras(Math.floor(min / 60))}:${dosCifras(min % 60)}`;

// El horario en el lenguaje de schema.org, o null si el texto no se entiende sin suponer.
function horarioSchema(texto) {
  const t = normal(texto);
  if (!t || CERRADO.test(t)) return null;

  const { indices, desde, hasta } = diasDe(t);
  let dias = indices;
  if (TODOS.test(t)) dias = [0, 1, 2, 3, 4, 5, 6];
  else if (!indices.length) return null;
  else if (indices.length === 2) {
    // "Lun a Sáb" es un rango; "Lun y Sáb" son dos días sueltos. Lo dice el separador.
    const entre = t.slice(desde, hasta).replace(RE_DIA, ' ');
    const esRango = /(^|\s)(a|al|hasta)(\s|$)/.test(entre) || /[-–—/]/.test(entre);
    if (esRango) {
      const [ini, fin] = indices;
      if (fin < ini) return null;   // "Sáb a Lun" da la vuelta a la semana: no se supone.
      dias = [];
      for (let i = ini; i <= fin; i += 1) dias.push(i);
    }
  }

  // Los días ya se leyeron: se quitan para que los números que queden sean horas y nada más.
  const soloHoras = t.replace(RE_DIA, ' ');
  const horas = [];
  for (const m of soloHoras.matchAll(RE_HORA)) {
    const min = minutosDe(m[1], m[2], m[3]);
    if (min < 0) return null;
    horas.push({ min, conMarca: Boolean(m[3]) });
  }
  // Dos y solo dos: una apertura y un cierre. Un horario partido en dos tramos necesitaría
  // dos bloques y no hay forma de saber cuál va con cuál sin suponer.
  if (horas.length !== 2) return null;

  const [abre, cierra] = horas;
  if (abre.min === cierra.min) return null;
  // Sin am ni pm, un cierre anterior a la apertura solo se arregla suponiendo. No se supone.
  if (cierra.min < abre.min && !cierra.conMarca) return null;
  if (cierra.min < abre.min) return null;   // "9 pm a 6 pm" tampoco tiene lectura.

  return {
    '@type': 'OpeningHoursSpecification',
    dayOfWeek: dias.map((i) => DIAS[i].nombre),
    opens: comoReloj(abre.min),
    closes: comoReloj(cierra.min),
  };
}

const EN_ESPANOL = ['Lunes', 'Martes', 'Miércoles', 'Jueves', 'Viernes', 'Sábado', 'Domingo'];
const EN_INGLES = DIAS.map((d) => d.nombre);

// Lo que se entendió, en una frase, para enseñárselo al dueño en Ajustes. Vacío si no se
// entendió nada: el panel entonces le avisa de que ese horario no se va a declarar.
//
// Tres días seguidos o más se dicen como rango ("Lunes a Sábado"); dos o sueltos, en lista.
function resumenDeHorario(texto) {
  const h = horarioSchema(texto);
  if (!h) return '';
  const indices = h.dayOfWeek.map((d) => EN_INGLES.indexOf(d));
  const seguidos = indices.length > 2 && indices.every((v, i) => i === 0 || v === indices[i - 1] + 1);
  const nombres = indices.map((i) => EN_ESPANOL[i]);
  const dias = seguidos ? `${nombres[0]} a ${nombres[nombres.length - 1]}` : nombres.join(', ');
  return `${dias}, de ${h.opens} a ${h.closes}`;
}

module.exports = { horarioSchema, resumenDeHorario };
