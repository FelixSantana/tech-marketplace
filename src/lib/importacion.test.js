import { describe, it, expect } from 'vitest';
import { createRequire } from 'node:module';
import { AJUSTES_POR_DEFECTO, ajustesDeImportacion, limpiarAjustesDeImportacion, ejemploDeMargen } from './importacion';

const require = createRequire(import.meta.url);
const servidor = require('../../api/_lib/importador.cjs');

// Los dos lados tienen que decir lo mismo. Si alguien cambia el margen por defecto en uno y no
// en el otro, el panel enseñaría un precio y el servidor calcularía otro.
describe('el navegador y el servidor no se separan', () => {
  it('coinciden en los valores por defecto', () => {
    expect(AJUSTES_POR_DEFECTO).toEqual(servidor.AJUSTES_POR_DEFECTO);
  });

  it('limpian los ajustes igual, incluso cuando llegan rotos', () => {
    for (const a of [{ margen: 40, redondeo: 50 }, { margen: 0, redondeo: 0 }, { margen: 999999 },
      { margen: -1, redondeo: -1 }, { margen: 'x' }, {}, null]) {
      expect(limpiarAjustesDeImportacion(a), JSON.stringify(a)).toEqual(servidor.ajustesDeImportacion({ importacion: a }));
    }
  });

  it('el ejemplo del panel da el mismo número que el cálculo del servidor', () => {
    for (const a of [{ margen: 40, redondeo: 50 }, { margen: 25, redondeo: 100 }, { margen: 10, redondeo: 0 }]) {
      const delServidor = servidor.precioDeVenta(5650, { importacion: a });
      expect(ejemploDeMargen(a, 'RD$'), JSON.stringify(a)).toContain(delServidor.toLocaleString('es-DO', { minimumFractionDigits: 2, maximumFractionDigits: 2 }));
    }
  });
});

describe('ajustesDeImportacion', () => {
  it('lee lo que hay guardado en los ajustes de la tienda', () => {
    expect(ajustesDeImportacion({ importacion: { margen: 25, redondeo: 100 } })).toEqual({ margen: 25, redondeo: 100 });
  });

  it('una tienda que nunca lo tocó usa el valor de partida', () => {
    expect(ajustesDeImportacion({})).toEqual(AJUSTES_POR_DEFECTO);
    expect(ajustesDeImportacion(null)).toEqual(AJUSTES_POR_DEFECTO);
  });
});
