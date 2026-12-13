import { describe, it, expect } from 'vitest';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const {
  hostLimpio, monedaLimpia, limpiarSuplidor, limpiarSuplidores, suplidoresDeAjustes,
  MAX_SUPLIDORES, MONEDAS,
} = require('./suplidores.cjs');

describe('hostLimpio', () => {
  it('acepta un dominio normal', () => {
    expect(hostLimpio('tienda.example.com')).toBe('tienda.example.com');
    expect(hostLimpio('example.com.do')).toBe('example.com.do');
  });

  it('acepta que peguen la URL entera, que es lo que va a pasar', () => {
    expect(hostLimpio('https://dataimport.com/tienda/un-monitor/')).toBe('dataimport.com');
    expect(hostLimpio('http://tienda.example.com:8080/a/b?c=1#d')).toBe('tienda.example.com');
    expect(hostLimpio('  HTTPS://WWW.Example.COM/x  ')).toBe('example.com');
    expect(hostLimpio('example.com.')).toBe('example.com');
    expect(hostLimpio('usuario:clave@example.com')).toBe('example.com');
  });

  it('quita el www porque suplidorDe también lo quita; si no, nunca casarían', () => {
    expect(hostLimpio('www.example.com')).toBe('example.com');
  });

  // El motivo de ser estrictos: esta comprobación es, junto con la de la IP en cada salto, lo
  // que impide pedirle al servidor que descargue direcciones internas.
  it('rechaza una IP escrita a mano', () => {
    for (const v of ['127.0.0.1', '169.254.169.254', '10.0.0.1', '192.168.1.1', 'http://169.254.169.254/latest/meta-data/']) {
      expect(hostLimpio(v)).toBe('');
    }
  });

  it('rechaza IPv6 entre corchetes', () => {
    expect(hostLimpio('[::1]')).toBe('');
    expect(hostLimpio('https://[fd00::1]/x')).toBe('');
  });

  it('rechaza nombres que solo existen puertas adentro', () => {
    for (const v of ['localhost', 'servidor.local', 'api.internal', 'caja.lan', 'algo.corp', 'x.test', 'y.example', 'z.invalid', 'w.onion']) {
      expect(hostLimpio(v)).toBe('');
    }
  });

  it('rechaza un nombre de una sola etiqueta', () => {
    expect(hostLimpio('intranet')).toBe('');
    expect(hostLimpio('servidor')).toBe('');
  });

  it('rechaza caracteres que no pinta nada en un nombre', () => {
    for (const v of ['ex ample.com', 'ex_ample.com', 'tiendá.com', 'a..b.com', '-mal.com', 'mal-.com', 'a.b$c.com']) {
      expect(hostLimpio(v)).toBe('');
    }
  });

  it('acepta la forma punycode de un dominio con tildes', () => {
    expect(hostLimpio('xn--tienda-9za.com')).toBe('xn--tienda-9za.com');
  });

  it('rechaza un TLD que no sean letras', () => {
    expect(hostLimpio('example.c0m')).toBe('');
    expect(hostLimpio('example.1')).toBe('');
  });

  it('rechaza lo vacío y lo que no es texto', () => {
    for (const v of ['', '   ', null, undefined, 0, {}, []]) expect(hostLimpio(v)).toBe('');
  });

  it('rechaza un nombre más largo de lo que permite el DNS', () => {
    expect(hostLimpio(`${'a'.repeat(250)}.com`)).toBe('');
  });
});

describe('monedaLimpia', () => {
  it('acepta las tres de la lista, en cualquier caja', () => {
    expect(monedaLimpia('dop')).toBe('DOP');
    expect(monedaLimpia(' USD ')).toBe('USD');
    expect(monedaLimpia('Eur')).toBe('EUR');
  });

  it('no inventa ninguna otra', () => {
    for (const v of ['RD$', 'pesos', 'MXN', '', null, 1]) expect(monedaLimpia(v)).toBe('');
  });
});

describe('limpiarSuplidor', () => {
  it('deja host, nombre y moneda', () => {
    expect(limpiarSuplidor({ host: 'https://www.Tienda.Example.com/p/x', nombre: '  Mi   Suplidor  ', moneda: 'dop' }))
      .toEqual({ host: 'tienda.example.com', nombre: 'Mi Suplidor', moneda: 'DOP' });
  });

  it('sin nombre se usa el host, que es mejor que una fila en blanco', () => {
    expect(limpiarSuplidor({ host: 'example.com', moneda: 'USD' }).nombre).toBe('example.com');
  });

  // Preferible que no funcione a que funcione con la moneda equivocada: un costo en USD
  // tratado como DOP publica una laptop a sesenta veces su precio.
  it('sin moneda válida no hay suplidor', () => {
    expect(limpiarSuplidor({ host: 'example.com' })).toBeNull();
    expect(limpiarSuplidor({ host: 'example.com', moneda: 'pesos' })).toBeNull();
  });

  it('sin host válido no hay suplidor', () => {
    expect(limpiarSuplidor({ host: '127.0.0.1', moneda: 'DOP' })).toBeNull();
    expect(limpiarSuplidor({ moneda: 'DOP' })).toBeNull();
    expect(limpiarSuplidor(null)).toBeNull();
  });

  it('corta el nombre largo', () => {
    expect(limpiarSuplidor({ host: 'example.com', nombre: 'x'.repeat(80), moneda: 'DOP' }).nombre).toHaveLength(40);
  });
});

describe('limpiarSuplidores', () => {
  it('tira lo que no sirve y se queda con lo que sí', () => {
    const r = limpiarSuplidores([
      { host: 'uno.example.com', moneda: 'DOP' },
      { host: '10.0.0.1', moneda: 'DOP' },
      null,
      { host: 'dos.example.com', moneda: 'USD', nombre: 'Dos' },
      { host: 'tres.example.com' },
    ]);
    expect(r.map((s) => s.host)).toEqual(['uno.example.com', 'dos.example.com']);
  });

  it('no repite un host, aunque venga escrito distinto', () => {
    const r = limpiarSuplidores([
      { host: 'example.com', moneda: 'DOP', nombre: 'Primero' },
      { host: 'https://www.example.com/x', moneda: 'USD', nombre: 'Segundo' },
    ]);
    expect(r).toHaveLength(1);
    expect(r[0].nombre).toBe('Primero');
  });

  it('tiene tope', () => {
    const muchos = Array.from({ length: MAX_SUPLIDORES + 5 }, (_, i) => ({ host: `s${i}.example.com`, moneda: 'DOP' }));
    expect(limpiarSuplidores(muchos)).toHaveLength(MAX_SUPLIDORES);
  });

  it('aguanta que no sea una lista', () => {
    for (const v of [null, undefined, 'ay', 42, {}]) expect(limpiarSuplidores(v)).toEqual([]);
  });
});

describe('suplidoresDeAjustes', () => {
  it('lee la lista de los ajustes', () => {
    expect(suplidoresDeAjustes({ suplidores: [{ host: 'example.com', moneda: 'DOP' }] })).toHaveLength(1);
  });

  it('unos ajustes sin lista no son un error', () => {
    expect(suplidoresDeAjustes({})).toEqual([]);
    expect(suplidoresDeAjustes(null)).toEqual([]);
  });
});

describe('MONEDAS', () => {
  it('son las tres que se pueden elegir', () => {
    expect(MONEDAS).toEqual(['DOP', 'USD', 'EUR']);
  });
});
