import { describe, it, expect } from 'vitest';
import { createRequire } from 'node:module';
import { relacionados, MAX_RELACIONADOS } from './relacionados';

const require = createRequire(import.meta.url);
const servidor = require('../../api/_lib/relacionados.cjs');

const p = (id, category, extra) => ({ id, name: `Producto ${id}`, price: 1000, category, ...extra });

const CATALOGO = [
  p('a', 'Laptops'),
  p('b', 'Laptops'),
  p('c', 'Monitores'),
  p('d', 'Laptops', { destacado: true }),
  p('e', 'Laptops'),
  p('f', ' Laptops '),
  p('g', ''),
];

const ids = (lista) => lista.map((x) => x.id);

describe('los otros de la misma categoria', () => {
  it('trae los de su categoria y nada mas', () => {
    expect(ids(relacionados(CATALOGO[0], CATALOGO))).not.toContain('c');
    expect(ids(relacionados(CATALOGO[0], CATALOGO))).not.toContain('g');
  });

  it('no se incluye a si mismo: enlazarse a si mismo no lleva a ninguna parte', () => {
    expect(ids(relacionados(CATALOGO[0], CATALOGO))).not.toContain('a');
  });

  it('los destacados van delante', () => {
    expect(ids(relacionados(CATALOGO[0], CATALOGO))[0]).toBe('d');
  });

  it('dentro de cada grupo respeta el orden del catalogo, para que el HTML se pueda cachear', () => {
    expect(ids(relacionados(CATALOGO[0], CATALOGO))).toEqual(['d', 'b', 'e', 'f']);
    expect(ids(relacionados(CATALOGO[0], CATALOGO))).toEqual(ids(relacionados(CATALOGO[0], CATALOGO)));
  });

  it('los espacios alrededor del nombre de la categoria no separan productos', () => {
    expect(ids(relacionados(CATALOGO[0], CATALOGO))).toContain('f');
  });

  it('un producto solo en su categoria no enseña el bloque', () => {
    expect(relacionados(CATALOGO[2], CATALOGO)).toEqual([]);
  });

  it('un producto sin categoria tampoco', () => {
    expect(relacionados(CATALOGO[6], CATALOGO)).toEqual([]);
  });

  it('corta en seis: mas enlaces reparten entre mas paginas lo mismo', () => {
    const muchos = Array.from({ length: 20 }, (_, i) => p(`x${i}`, 'Cables'));
    expect(relacionados(muchos[0], muchos)).toHaveLength(MAX_RELACIONADOS);
    expect(MAX_RELACIONADOS).toBe(6);
  });

  it('se le puede pedir otro tope', () => {
    expect(relacionados(CATALOGO[0], CATALOGO, 2)).toHaveLength(2);
    expect(relacionados(CATALOGO[0], CATALOGO, 0)).toEqual([]);
  });

  it('aguanta un catalogo vacio o roto sin caerse', () => {
    expect(relacionados(CATALOGO[0], [])).toEqual([]);
    expect(relacionados(CATALOGO[0], null)).toEqual([]);
    expect(relacionados(null, CATALOGO)).toEqual([]);
    expect(relacionados(CATALOGO[0], [null, undefined, ...CATALOGO])).toHaveLength(4);
  });
});

// Si React pintara una lista y el servidor otra, el visitante veria una cosa y el rastreador
// otra. Eso tiene nombre y Google lo penaliza.
describe('el navegador y el servidor eligen los mismos', () => {
  it('sobre cada producto del catalogo', () => {
    for (const producto of CATALOGO) {
      expect([producto.id, ids(relacionados(producto, CATALOGO))])
        .toEqual([producto.id, ids(servidor.relacionados(producto, CATALOGO))]);
    }
  });

  it('y el tope es el mismo numero', () => {
    expect(MAX_RELACIONADOS).toBe(servidor.MAX_RELACIONADOS);
  });
});
