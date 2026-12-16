import { describe, it, expect } from 'vitest';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { monedaIso } = require('./moneda.cjs');

// Sin entorno, para que las pruebas no dependan de lo que haya en la máquina que las corre.
const SIN_ENTORNO = {};

describe('monedaIso', () => {
  // El caso que costó los 42 productos: "RD$" es lo que el dueño escribe en Ajustes, y es lo
  // que la portada publicaba como oferta sin moneda ninguna.
  it('traduce el símbolo dominicano', () => {
    expect(monedaIso('RD$', SIN_ENTORNO)).toBe('DOP');
    expect(monedaIso('rd$', SIN_ENTORNO)).toBe('DOP');
    expect(monedaIso('  RD$  ', SIN_ENTORNO)).toBe('DOP');
  });

  it('traduce los otros símbolos sin doble lectura', () => {
    expect(monedaIso('US$', SIN_ENTORNO)).toBe('USD');
    expect(monedaIso('€', SIN_ENTORNO)).toBe('EUR');
    expect(monedaIso('£', SIN_ENTORNO)).toBe('GBP');
  });

  it('deja pasar un código ISO ya escrito', () => {
    expect(monedaIso('DOP', SIN_ENTORNO)).toBe('DOP');
    expect(monedaIso('USD', SIN_ENTORNO)).toBe('USD');
    expect(monedaIso('eur', SIN_ENTORNO)).toBe('EUR');
  });

  // "$" significa pesos en Santo Domingo y dólares en media América, y la diferencia son sesenta
  // veces el precio. Publicar una de las dos a ciegas le miente a quien va a comprar.
  it('no adivina con el símbolo ambiguo', () => {
    expect(monedaIso('$', SIN_ENTORNO)).toBe('');
  });

  it('no inventa nada con un valor que no reconoce', () => {
    for (const v of ['', null, undefined, 'Q', 'pesos', '1234', {}]) {
      expect(monedaIso(v, SIN_ENTORNO)).toBe('');
    }
  });

  // La salida para una tienda cuya moneda no se reconoce por el símbolo: el código va en una
  // variable de entorno, no escrito en el código, por lo mismo que TIENDA_PREFIJO.
  it('usa MONEDA_ISO cuando el símbolo no basta', () => {
    expect(monedaIso('$', { MONEDA_ISO: 'USD' })).toBe('USD');
    expect(monedaIso('Q', { MONEDA_ISO: 'gtq' })).toBe('GTQ');
    expect(monedaIso('', { MONEDA_ISO: 'EUR' })).toBe('EUR');
  });

  it('ignora un MONEDA_ISO que no tiene forma de código', () => {
    for (const v of ['pesos', 'US', 'USDD', '12', ' ']) {
      expect(monedaIso('$', { MONEDA_ISO: v })).toBe('');
    }
  });

  // El símbolo manda sobre el entorno: es lo que el dueño ve en su propia tienda.
  it('el símbolo reconocido gana a la variable de entorno', () => {
    expect(monedaIso('RD$', { MONEDA_ISO: 'USD' })).toBe('DOP');
  });
});
