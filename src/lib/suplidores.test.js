import { describe, it, expect } from 'vitest';
import { createRequire } from 'node:module';
import { MONEDAS, MAX_SUPLIDORES, MAX_NOMBRE, suplidoresDeAjustes, limpiarSuplidores } from './suplidores';

const require = createRequire(import.meta.url);
const servidor = require('../../api/_lib/suplidores.cjs');

describe('el navegador y el servidor no se separan', () => {
  it('coinciden en las monedas y en los topes', () => {
    expect(MONEDAS).toEqual(servidor.MONEDAS);
    expect(MAX_SUPLIDORES).toBe(servidor.MAX_SUPLIDORES);
    expect(MAX_NOMBRE).toBe(servidor.MAX_NOMBRE);
  });

  // Lo que de verdad importa: que el servidor no tire en silencio un suplidor que el panel ya
  // dio por bueno. Se le enseñaría al dueño una fila que al importar no existe.
  it('el servidor acepta todo lo que el panel guarda, si el host salió de la prueba', () => {
    const guardado = limpiarSuplidores([
      { host: 'uno.example.net', nombre: 'Uno', moneda: 'DOP' },
      { host: 'dos.example.net', nombre: '', moneda: 'USD' },
      { host: 'tres.example.net', nombre: 'x'.repeat(99), moneda: 'EUR' },
    ]);
    expect(servidor.limpiarSuplidores(guardado)).toEqual(guardado);
  });
});

describe('suplidoresDeAjustes', () => {
  it('lee la lista', () => {
    expect(suplidoresDeAjustes({ suplidores: [{ host: 'A.Example.net', nombre: ' Mi  Tienda ', moneda: 'usd' }] }))
      .toEqual([{ host: 'a.example.net', nombre: 'Mi Tienda', moneda: 'USD' }]);
  });

  it('una fila sin host no se pinta', () => {
    expect(suplidoresDeAjustes({ suplidores: [{ nombre: 'Sin host', moneda: 'DOP' }, null, 'ay'] })).toEqual([]);
  });

  it('una moneda que no existe cae en la primera, no se queda vacía', () => {
    expect(suplidoresDeAjustes({ suplidores: [{ host: 'a.example.net', moneda: 'pesos' }] })[0].moneda).toBe('DOP');
  });

  it('unos ajustes sin lista no son un error', () => {
    for (const v of [{}, null, undefined, { suplidores: 'no' }]) expect(suplidoresDeAjustes(v)).toEqual([]);
  });

  it('tiene tope', () => {
    const muchos = Array.from({ length: MAX_SUPLIDORES + 3 }, (_, i) => ({ host: `s${i}.example.net`, moneda: 'DOP' }));
    expect(suplidoresDeAjustes({ suplidores: muchos })).toHaveLength(MAX_SUPLIDORES);
  });
});

describe('limpiarSuplidores', () => {
  it('no repite hosts y rellena el nombre con el host', () => {
    const r = limpiarSuplidores([
      { host: 'a.example.net', moneda: 'DOP' },
      { host: 'A.EXAMPLE.NET', nombre: 'Repetido', moneda: 'USD' },
    ]);
    expect(r).toEqual([{ host: 'a.example.net', nombre: 'a.example.net', moneda: 'DOP' }]);
  });

  it('aguanta que no sea una lista', () => {
    for (const v of [null, undefined, 42, {}]) expect(limpiarSuplidores(v)).toEqual([]);
  });
});
