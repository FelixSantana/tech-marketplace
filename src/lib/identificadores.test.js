import { describe, it, expect } from 'vitest';
import { createRequire } from 'node:module';
import { esGtinValido, limpiarIdentificadores, skuDe, avisoDeGtin, LARGOS_GTIN } from './identificadores';

const require = createRequire(import.meta.url);
const servidor = require('../../api/_lib/identificadores.cjs');

// Codigos de barras reales, con su digito de control bueno.
const BUENOS = {
  'EAN-13': '4006381333931',
  'UPC-A': '036000291452',
  'EAN-8': '96385074',
  'GTIN-14': '10614141000415',
};

describe('el digito de control del codigo de barras', () => {
  for (const [tipo, codigo] of Object.entries(BUENOS)) {
    it(`acepta un ${tipo} bueno`, () => expect(esGtinValido(codigo)).toBe(true));
  }

  it('rechaza el mismo codigo con una cifra cambiada', () => {
    expect(esGtinValido('4006381333931')).toBe(true);
    expect(esGtinValido('4006381333932')).toBe(false);
    expect(esGtinValido('4006381334931')).toBe(false);
  });

  it('rechaza dos cifras intercambiadas', () => {
    expect(esGtinValido('4006381333913')).toBe(false);
  });

  it('rechaza un largo que no existe', () => {
    expect(esGtinValido('123456789')).toBe(false);
    expect(esGtinValido('1234567')).toBe(false);
  });

  it('rechaza lo que no sean cifras', () => {
    expect(esGtinValido('400638133393X')).toBe(false);
    expect(esGtinValido('no tengo')).toBe(false);
    expect(esGtinValido('')).toBe(false);
    expect(esGtinValido(null)).toBe(false);
    expect(esGtinValido(undefined)).toBe(false);
  });

  it('los cuatro largos que acepta son los que existen de verdad', () => {
    expect(LARGOS_GTIN).toEqual([8, 12, 13, 14]);
  });
});

describe('lo que se guarda del formulario', () => {
  it('recorta los espacios y los limites', () => {
    const r = limpiarIdentificadores({ marca: '  Dell  ', modelo: ' LM22-A200Y ', gtin: ' 4006381333931 ' });
    expect(r).toEqual({ marca: 'Dell', modelo: 'LM22-A200Y', gtin: '4006381333931' });
  });

  it('quita los guiones con que viene escrito un codigo de barras', () => {
    expect(limpiarIdentificadores({ gtin: '400-6381-333931' }).gtin).toBe('4006381333931');
  });

  it('un formulario vacio da tres cadenas vacias, no undefined', () => {
    expect(limpiarIdentificadores({})).toEqual({ marca: '', modelo: '', gtin: '' });
    expect(limpiarIdentificadores(null)).toEqual({ marca: '', modelo: '', gtin: '' });
  });

  // Se guarda aunque este mal: borrarle al dueño lo que acaba de escribir es peor que
  // guardarlo y avisarle. Lo que no pasa de aqui es la PUBLICACION.
  it('guarda un codigo malo, pero no lo publica', () => {
    expect(limpiarIdentificadores({ gtin: '4006381333932' }).gtin).toBe('4006381333932');
    expect(servidor.identificadoresSchema({ id: 'p_1', gtin: '4006381333932' }).gtin).toBeUndefined();
  });
});

describe('el aviso que ve el dueño bajo el campo', () => {
  it('no avisa de nada si esta vacio: el campo es opcional', () => {
    expect(avisoDeGtin('')).toBe('');
    expect(avisoDeGtin(null)).toBe('');
  });

  it('no avisa de nada si el codigo es bueno', () => {
    expect(avisoDeGtin('4006381333931')).toBe('');
  });

  it('dice cuantas cifras tiene cuando el largo no cuadra', () => {
    expect(avisoDeGtin('123456789')).toContain('9');
  });

  it('avisa de las letras y de la cifra mal por separado', () => {
    expect(avisoDeGtin('40063813339AB')).toContain('números');
    expect(avisoDeGtin('4006381333932')).toContain('cifra');
  });
});

describe('el SKU', () => {
  it('sale del ID interno, que no cambia aunque cambie el nombre', () => {
    expect(skuDe({ id: 'p_1734567890_5x771', name: 'Nombre viejo' })).toBe('p_1734567890_5x771');
    expect(skuDe({ id: 'p_1734567890_5x771', name: 'Nombre nuevo' })).toBe('p_1734567890_5x771');
  });

  it('no deja espacios ni signos raros dentro', () => {
    expect(skuDe({ id: 'p 17 #345' })).toBe('p-17-345');
  });

  it('un producto sin ID no tiene SKU, y entonces no se declara', () => {
    expect(skuDe({})).toBe('');
    expect(servidor.identificadoresSchema({}).sku).toBeUndefined();
  });
});

describe('el trozo de JSON-LD', () => {
  const schema = servidor.identificadoresSchema;

  it('publica los cuatro campos cuando estan todos', () => {
    expect(schema({ id: 'p_1_5x771', marca: 'Dahua', modelo: 'LM22-A200Y', gtin: '4006381333931' })).toEqual({
      brand: { '@type': 'Brand', name: 'Dahua' },
      mpn: 'LM22-A200Y',
      gtin: '4006381333931',
      sku: 'p_1_5x771',
    });
  });

  // Un `brand` vacio no es neutral: Google lo cuenta como declarado y mal.
  it('un campo vacio no se declara, se omite', () => {
    const r = schema({ id: 'p_1_5x771', marca: '  ', modelo: '', gtin: '' });
    expect(r).toEqual({ sku: 'p_1_5x771' });
    expect('brand' in r).toBe(false);
    expect('mpn' in r).toBe(false);
    expect('gtin' in r).toBe(false);
  });

  it('un producto de hoy, sin ninguno de los tres, sigue teniendo SKU', () => {
    expect(schema({ id: 'p_1_5x771', name: 'Cable HDMI' })).toEqual({ sku: 'p_1_5x771' });
  });

  it('la marca va envuelta en un objeto Brand, no como texto suelto', () => {
    expect(schema({ id: 'p_1', marca: 'HP' }).brand).toEqual({ '@type': 'Brand', name: 'HP' });
  });
});

// Las dos copias tienen que decidir igual: si el panel valida con una cuenta y el servidor
// publica con otra, el dueño guarda un codigo que el cree bueno y que nunca sale.
describe('el navegador y el servidor opinan lo mismo', () => {
  const casos = [
    '4006381333931', '036000291452', '96385074', '10614141000415',
    '4006381333932', '123456789', '', 'abc', '400-6381-333931', '0000000000000',
  ];

  it('sobre si cada codigo es valido', () => {
    for (const c of casos) expect([c, esGtinValido(c)]).toEqual([c, servidor.esGtinValido(c)]);
  });

  it('sobre lo que se guarda del formulario', () => {
    for (const c of casos) {
      expect(limpiarIdentificadores({ marca: ' X ', modelo: 'Y', gtin: c }))
        .toEqual(servidor.limpiarIdentificadores({ marca: ' X ', modelo: 'Y', gtin: c }));
    }
  });

  it('sobre el SKU', () => {
    for (const id of ['p_1_5x771', 'p 2 #3', '', null]) {
      expect(skuDe({ id })).toBe(servidor.skuDe({ id }));
    }
  });

  it('y los limites son los mismos numeros', () => {
    expect(LARGOS_GTIN).toEqual(servidor.LARGOS_GTIN);
  });
});
