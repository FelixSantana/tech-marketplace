// Los ajustes del importador, en el navegador. El espejo del servidor está en
// api/_lib/importador.cjs y una prueba cruzada comprueba que los dos no se separan.
//
// Son dos números y nada más: lo que se le suma al costo del suplidor y a qué múltiplo se sube
// el resultado. El cálculo vive en el servidor, que es quien trae el costo; aquí solo se
// guardan y se enseñan.

export const AJUSTES_POR_DEFECTO = { margen: 40, redondeo: 50 };
export const MAX_MARGEN = 500;
export const MAX_REDONDEO = 1000;

const enRango = (v, min, max, porDefecto) => {
  const n = Number(v);
  return Number.isFinite(n) && n >= min && n <= max ? n : porDefecto;
};

export function ajustesDeImportacion(settings) {
  const i = (settings && settings.importacion) || {};
  return {
    margen: enRango(i.margen, 0, MAX_MARGEN, AJUSTES_POR_DEFECTO.margen),
    redondeo: enRango(i.redondeo, 0, MAX_REDONDEO, AJUSTES_POR_DEFECTO.redondeo),
  };
}

export const limpiarAjustesDeImportacion = (a) => ajustesDeImportacion({ importacion: a });

// Lo que se enseña debajo del campo, para que el margen no sea un número abstracto.
export function ejemploDeMargen({ margen, redondeo }, moneda = 'RD$') {
  const costo = 5650;
  const bruto = costo * (1 + margen / 100);
  const final = redondeo > 0 ? Math.ceil(Math.round(bruto * 100) / (redondeo * 100)) * redondeo : Math.round(bruto * 100) / 100;
  const n = (x) => `${moneda} ${x.toLocaleString('es-DO', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
  return `Un costo de ${n(costo)} se publicaría en ${n(final)}.`;
}
