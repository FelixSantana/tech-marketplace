// Espejo en el navegador de api/_lib/politicas.cjs, para el formulario del panel. Aquí solo
// está lo que el panel necesita: limpiar lo que el dueño escribe y decirle qué le falta. El
// schema que ve Google lo arma el servidor, y una prueba cruzada compara las dos limpiezas.

export const MAX_DIAS_DEVOLUCION = 365;
export const QUIEN_PAGA = ['tienda', 'cliente'];
export const DONDE_DEVOLVER = ['tienda', 'correo'];
export const PAIS = /^[A-Z]{2}$/;

const entero = (n, max) => {
  const v = Math.floor(Number(n));
  return Number.isFinite(v) && v > 0 ? Math.min(v, max) : 0;
};

export function ajustesDeDevolucion(settings) {
  const d = (settings && settings.devoluciones) || {};
  return {
    configurado: d.configurado === true,
    acepta: d.acepta === true,
    dias: entero(d.dias, MAX_DIAS_DEVOLUCION),
    quienPaga: QUIEN_PAGA.includes(d.quienPaga) ? d.quienPaga : 'cliente',
    donde: DONDE_DEVOLVER.includes(d.donde) ? d.donde : 'tienda',
  };
}

export const paisValido = (v) => PAIS.test(String(v || '').trim().toUpperCase());

// Qué le falta para que esto llegue a publicarse. Es un aviso, no un bloqueo: el dueño puede
// guardar a medias y seguir, y lo único que pasa es que Google no lo ve todavía.
//
// Existe porque el fallo silencioso aquí es cruel: rellenas el formulario entero, guardas, y
// no se publica nada porque falta el país en otra pestaña. Sin este aviso, eso se descubre
// semanas después mirando Search Console.
export function faltaParaPublicar(settings) {
  const s = settings || {};
  const d = ajustesDeDevolucion(s);
  if (!d.configurado) return '';
  if (!paisValido(((s.negocio) || {}).pais)) return 'Falta el país en Datos del negocio, arriba. Sin él, Google no admite la política.';
  if (d.acepta && !d.dias) return 'Di en cuántos días aceptas la devolución. Sin el plazo no se publica.';
  return '';
}

// LA POLITICA DE DEVOLUCION, ESCRITA PARA QUE LA LEA UNA PERSONA.
//
// Se le estaba declarando a Google —30 dias, gratis, en tienda— y no aparecia en ningun sitio
// de la tienda. El apartado del pie se llamaba "Garantia y devoluciones" y solo hablaba de
// garantia. Eso es un problema de dos caras: Google pide que los datos estructurados
// coincidan con lo que se ve en la pagina, y, mas importante, el cliente que duda si puede
// devolver algo no encuentra la respuesta y no compra.
//
// Sale de los mismos ajustes que el schema y de ninguna otra parte: una frase escrita a mano
// aqui se desincronizaria del dato el dia que el dueño cambie el plazo.
export function textoDeDevolucion(settings) {
  const d = ajustesDeDevolucion(settings);
  if (!d.configurado) return null;
  if (!d.acepta) return { resumen: 'No se aceptan devoluciones.', detalle: '' };
  if (!d.dias) return null;   // acepta pero sin plazo: no hay nada firme que prometer

  const dias = `${d.dias} ${d.dias === 1 ? 'día' : 'días'}`;
  const gratis = d.quienPaga === 'tienda';
  const detalle = d.donde === 'tienda'
    ? (gratis ? 'La devolución se hace en la tienda y no te cuesta nada.'
      : 'La devolución se hace en la tienda y el envío corre por tu cuenta.')
    : (gratis ? 'La devolución se hace por correo y nosotros pagamos el envío.'
      : 'La devolución se hace por correo y el envío corre por tu cuenta.');
  return { resumen: `Devoluciones hasta ${dias} después de la compra.`, detalle };
}
