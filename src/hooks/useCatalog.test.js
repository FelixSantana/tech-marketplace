import { describe, it, expect } from 'vitest';
import { hasVariants, getVariants, getVariant, getUnitPrice, getMinPrice, getStockQty, pedirCatalogo } from './useCatalog';

const sinVariantes = { id: 'p1', name: 'Mouse', price: 1200, stockQty: 5 };
const conVariantes = {
  id: 'p2', name: 'Laptop', price: 18000, stockQty: 4, variantAxis: 'Capacidad',
  variants: [
    { id: 'v1', label: '256GB SSD', price: 18000, stockQty: 3 },
    { id: 'v2', label: '512GB SSD', price: 22000, stockQty: 1 },
  ],
};
const variantesAgotadas = {
  id: 'p3', name: 'Teclado', price: 900, stockQty: 0, variantAxis: 'Color',
  variants: [{ id: 'v3', label: 'Negro', price: 900, stockQty: 0 }],
};

describe('hasVariants', () => {
  it('es falso sin el campo', () => expect(hasVariants(sinVariantes)).toBe(false));
  it('es falso con lista vacia', () => expect(hasVariants({ ...sinVariantes, variants: [] })).toBe(false));
  it('es verdadero con variantes', () => expect(hasVariants(conVariantes)).toBe(true));
});

describe('getVariants', () => {
  it('devuelve lista vacia sin variantes', () => expect(getVariants(sinVariantes)).toEqual([]));
  it('devuelve lista vacia si el campo no es arreglo', () => expect(getVariants({ ...sinVariantes, variants: 'x' })).toEqual([]));
  it('devuelve las variantes', () => expect(getVariants(conVariantes)).toHaveLength(2));
});

describe('getVariant', () => {
  it('resuelve por id', () => expect(getVariant(conVariantes, 'v2').label).toBe('512GB SSD'));
  it('devuelve null con id inexistente', () => expect(getVariant(conVariantes, 'nope')).toBeNull());
  it('devuelve null sin variantId', () => expect(getVariant(conVariantes, null)).toBeNull());
  it('devuelve null en producto sin variantes', () => expect(getVariant(sinVariantes, 'v1')).toBeNull());
});

describe('getStockQty', () => {
  it('mantiene el comportamiento actual sin variantes', () => expect(getStockQty(sinVariantes)).toBe(5));
  it('mantiene el default de 999 cuando no hay dato', () => expect(getStockQty({ id: 'x' })).toBe(999));
  it('mantiene stock false como agotado', () => expect(getStockQty({ id: 'x', stock: false })).toBe(0));
  it('suma el stock de las variantes', () => expect(getStockQty(conVariantes)).toBe(4));
  it('ignora el stockQty del producto cuando hay variantes', () => {
    expect(getStockQty({ ...conVariantes, stockQty: 999 })).toBe(4);
  });
  it('suma cero cuando todas las variantes estan agotadas', () => expect(getStockQty(variantesAgotadas)).toBe(0));
});

describe('getUnitPrice', () => {
  it('usa el precio del producto sin variantes', () => expect(getUnitPrice(sinVariantes, null)).toBe(1200));
  it('usa el precio de la variante elegida', () => expect(getUnitPrice(conVariantes, 'v2')).toBe(22000));
  it('devuelve null si la variante no existe', () => expect(getUnitPrice(conVariantes, 'nope')).toBeNull());
  it('devuelve null si el producto tiene variantes y no se eligio ninguna', () => {
    expect(getUnitPrice(conVariantes, null)).toBeNull();
  });
});

describe('getMinPrice', () => {
  it('usa el precio del producto sin variantes', () => expect(getMinPrice(sinVariantes)).toBe(1200));
  it('devuelve el minimo de las variantes', () => expect(getMinPrice(conVariantes)).toBe(18000));
  it('ignora el precio del producto cuando hay variantes', () => {
    expect(getMinPrice({ ...conVariantes, price: 1 })).toBe(18000);
  });
});

// El reintento al pedir el catalogo.
//
// Importa porque desde que Google ejecuta JavaScript, un fallo de red de medio segundo mientras
// pasa el rastreador no es un parpadeo: es una pagina de error indexada con un 200 delante, que
// es lo que Google llama Soft 404. Ya costo la indexacion de la tienda una vez por otra via
// —robots.txt tapaba /api/catalog—, y esta es la otra puerta.
describe('pedirCatalogo', () => {
  const ok = { ok: true, status: 200 };
  // Un demorar que no espera de verdad: la prueba no tiene por que tardar 700ms.
  const sinEsperar = () => Promise.resolve();

  it('devuelve la respuesta buena al primer intento y no vuelve a pedir', async () => {
    let veces = 0;
    const buscar = () => { veces += 1; return Promise.resolve(ok); };
    const r = await pedirCatalogo({ buscar, demorar: sinEsperar });
    expect(r.respuesta).toBe(ok);
    expect(veces).toBe(1);
  });

  it('reintenta cuando la red falla y se queda con el segundo intento', async () => {
    let veces = 0;
    const buscar = () => { veces += 1; return veces === 1 ? Promise.reject(new Error('sin red')) : Promise.resolve(ok); };
    const r = await pedirCatalogo({ buscar, demorar: sinEsperar });
    expect(r.respuesta).toBe(ok);
    expect(veces).toBe(2);
  });

  it('reintenta un 500, que es justo el fallo que se arregla solo', async () => {
    let veces = 0;
    const buscar = () => { veces += 1; return Promise.resolve(veces === 1 ? { ok: false, status: 500 } : ok); };
    const r = await pedirCatalogo({ buscar, demorar: sinEsperar });
    expect(r.respuesta).toBe(ok);
    expect(veces).toBe(2);
  });

  it('reintenta el 503 de la base sin conectar', async () => {
    let veces = 0;
    const buscar = () => { veces += 1; return Promise.resolve(veces === 1 ? { ok: false, status: 503 } : ok); };
    expect((await pedirCatalogo({ buscar, demorar: sinEsperar })).respuesta).toBe(ok);
    expect(veces).toBe(2);
  });

  // Un 4xx es una respuesta firme: repetirla da lo mismo y solo retrasa el mensaje de error.
  it('no reintenta un 404 ni un 401', async () => {
    for (const status of [400, 401, 404]) {
      let veces = 0;
      const buscar = () => { veces += 1; return Promise.resolve({ ok: false, status }); };
      const r = await pedirCatalogo({ buscar, demorar: sinEsperar });
      expect(r.respuesta.status).toBe(status);
      expect(veces).toBe(1);
    }
  });

  it('se rinde tras dos intentos y devuelve el fallo', async () => {
    let veces = 0;
    const buscar = () => { veces += 1; return Promise.reject(new Error('sin red')); };
    const r = await pedirCatalogo({ buscar, demorar: sinEsperar });
    expect(r.respuesta).toBeUndefined();
    expect(r.fallo.message).toBe('sin red');
    expect(veces).toBe(2);
  });

  it('devuelve el último 5xx cuando los dos intentos fallan igual', async () => {
    const buscar = () => Promise.resolve({ ok: false, status: 502 });
    const r = await pedirCatalogo({ buscar, demorar: sinEsperar });
    expect(r.respuesta.status).toBe(502);
  });

  // Solo se espera entre intentos, nunca antes del primero: el caso normal es que todo vaya bien
  // y nadie tiene que mirar una pantalla de carga 700ms de mas por una precaucion.
  it('no hace esperar al visitante cuando no hace falta', async () => {
    const esperas = [];
    await pedirCatalogo({ buscar: () => Promise.resolve(ok), demorar: (ms) => { esperas.push(ms); return Promise.resolve(); } });
    expect(esperas).toEqual([]);
  });

  it('espera una sola vez antes del segundo intento', async () => {
    const esperas = [];
    let veces = 0;
    await pedirCatalogo({
      buscar: () => { veces += 1; return veces === 1 ? Promise.reject(new Error('x')) : Promise.resolve(ok); },
      demorar: (ms) => { esperas.push(ms); return Promise.resolve(); },
    });
    expect(esperas).toHaveLength(1);
    expect(esperas[0]).toBeGreaterThan(0);
    expect(esperas[0]).toBeLessThanOrEqual(1000);
  });
});
