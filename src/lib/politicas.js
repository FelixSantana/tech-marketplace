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
