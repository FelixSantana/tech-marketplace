// Calendario continuo para el grafico de visitas por dia.
//
// POR QUE EXISTE ESTE ARCHIVO: el API solo guarda los dias que tuvieron algun evento. Un dia
// sin visitas no llega con cero, llega AUSENTE (mira `resumen` en api/_lib/metricas.cjs: la
// serie se arma con Object.keys(base.dias)). Con barras eso casi daba igual, faltaba una barra
// y ya. Con una linea no: unir el dia 3 con el dia 7 dibuja una pendiente suave que no existio
// y convierte cuatro dias muertos en "iba subiendo". Asi que los huecos se rellenan aqui, en el
// cliente, y no en el API: el endpoint se queda como esta y esto es puro asunto de como se
// pinta.
//
// El eje empieza en el primer dia con datos, no hace `dias` dias. Si los contadores llevan tres
// dias puestos y el periodo es 90, noventa dias de ceros a la izquierda no dicen "no habia
// tienda", dicen "se te hundio el trafico", que es mentira.

export function hoyEnRD() {
  try { return new Date().toLocaleDateString('en-CA', { timeZone: 'America/Santo_Domingo' }); }
  catch { return new Date().toISOString().slice(0, 10); }
}

const ES_FECHA = /^\d{4}-\d{2}-\d{2}$/;
const entero = (v) => (Number.isFinite(Number(v)) ? Math.max(0, Math.trunc(Number(v))) : 0);

const sumarUnDia = (fecha) => {
  const d = new Date(`${fecha}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + 1);
  return d.toISOString().slice(0, 10);
};

const LETRAS = ['D', 'L', 'M', 'X', 'J', 'V', 'S'];
export const letraDelDia = (fecha) => LETRAS[new Date(`${fecha}T00:00:00Z`).getUTCDay()] || '';
export const diaYMes = (fecha) => `${Number(fecha.slice(8, 10))}/${Number(fecha.slice(5, 7))}`;

// Tope de seguridad. La serie nunca deberia pasar de 90 dias, pero una fecha corrupta en la
// base (un 1970 o un 2099) dejaria el bucle girando y colgaria el panel entero.
const MAX_DIAS = 400;

export function calendario(serie, hoy) {
  const limpias = (Array.isArray(serie) ? serie : [])
    .filter((d) => d && typeof d.fecha === 'string' && ES_FECHA.test(d.fecha));
  if (limpias.length === 0) return [];

  const porFecha = new Map(limpias.map((d) => [d.fecha, d]));
  const ordenadas = [...porFecha.keys()].sort();
  const desde = ordenadas[0];
  const ultima = ordenadas[ordenadas.length - 1];
  const fin = hoy && ES_FECHA.test(hoy) ? hoy : hoyEnRD();
  // Si hoy es posterior al ultimo dia con datos, el eje llega hasta hoy: que los dias muertos
  // de esta semana se vean es justo lo que se quiere mirar.
  const hasta = fin > ultima ? fin : ultima;

  const salida = [];
  for (let f = desde; f <= hasta && salida.length < MAX_DIAS; f = sumarUnDia(f)) {
    const d = porFecha.get(f);
    salida.push({
      fecha: f,
      visita: d ? entero(d.visita) : 0,
      pedido: d ? entero(d.pedido) : 0,
      letra: letraDelDia(f),
    });
  }
  return salida;
}
