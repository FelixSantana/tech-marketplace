import { describe, it, expect } from 'vitest';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const {
  paisIso, ajustesDeDevolucion, devolucionSchema, envioSchema,
  MAX_DIAS_DEVOLUCION,
} = require('./politicas.cjs');

// Una tienda con todo puesto, para no repetirlo en cada prueba.
const tienda = (extra = {}) => ({
  currency: 'RD$',
  negocio: { pais: 'DO' },
  envio: {
    activo: true,
    zonas: [{ id: 'z1', nombre: 'Santo Domingo', precio: 250 }, { id: 'z2', nombre: 'Santiago', precio: 450 }],
    retiroEnTienda: true,
    direccionTienda: 'Calle 1',
    pedidoMinimo: 0,
  },
  devoluciones: { configurado: true, acepta: true, dias: 7, quienPaga: 'cliente', donde: 'tienda' },
  ...extra,
});

describe('el país, que las dos políticas necesitan', () => {
  it('sale de los ajustes, en mayúsculas', () => {
    expect(paisIso({ negocio: { pais: 'do' } }, {})).toBe('DO');
    expect(paisIso({ negocio: { pais: '  US  ' } }, {})).toBe('US');
  });

  // Mismo reparto que MONEDA_ISO: una copia de esta tienda vendida a otro cliente no puede
  // llevar el país del primero escrito dentro del código.
  it('si no está en los ajustes, lo pone el entorno', () => {
    expect(paisIso({}, { PAIS_ISO: 'es' })).toBe('ES');
    expect(paisIso({ negocio: { pais: 'DO' } }, { PAIS_ISO: 'ES' })).toBe('DO');
  });

  it('lo que no sean dos letras no vale, y no se inventa nada', () => {
    for (const v of ['', 'D', 'DOM', '12', 'República Dominicana', null, undefined]) {
      expect(paisIso({ negocio: { pais: v } }, {}), String(v)).toBe('');
    }
    expect(paisIso({}, {})).toBe('');
  });

  // Lo tentador sería sacarlo de la moneda: DOP solo se usa aquí. Pero USD lo usan Estados
  // Unidos, Ecuador, Panamá y El Salvador, así que el mapa que acertara con esta tienda
  // fallaría con la siguiente. Es el mismo error que tenía 'DOP' escrito a mano en la ficha.
  it('NO se adivina a partir de la moneda', () => {
    expect(paisIso({ currency: 'RD$' }, {})).toBe('');
    expect(paisIso({ currency: 'DOP' }, {})).toBe('');
  });
});

describe('la política de devolución', () => {
  it('sin configurar no se publica nada', () => {
    expect(devolucionSchema({ negocio: { pais: 'DO' } }, {})).toBe(null);
    expect(devolucionSchema(tienda({ devoluciones: { configurado: false, acepta: true, dias: 7 } }), {})).toBe(null);
  });

  // El valor por defecto aquí no es prudente, es peligroso: "7 días" sería una promesa que el
  // dueño nunca hizo y que su cliente puede reclamarle.
  it('no se inventa un plazo', () => {
    expect(ajustesDeDevolucion({}).dias).toBe(0);
    expect(ajustesDeDevolucion({}).configurado).toBe(false);
    expect(devolucionSchema(tienda({ devoluciones: { configurado: true, acepta: true } }), {})).toBe(null);
  });

  it('declara el plazo, dónde se devuelve y quién paga', () => {
    const p = devolucionSchema(tienda(), {});
    expect(p).toEqual({
      '@type': 'MerchantReturnPolicy',
      applicableCountry: 'DO',
      returnPolicyCategory: 'https://schema.org/MerchantReturnFiniteReturnWindow',
      merchantReturnDays: 7,
      returnMethod: 'https://schema.org/ReturnInStore',
      returnFees: 'https://schema.org/ReturnShippingFees',
    });
  });

  it('la devolución gratis y la de mensajería se declaran distinto', () => {
    const p = devolucionSchema(tienda({ devoluciones: { configurado: true, acepta: true, dias: 30, quienPaga: 'tienda', donde: 'correo' } }), {});
    expect(p.returnFees).toBe('https://schema.org/FreeReturn');
    expect(p.returnMethod).toBe('https://schema.org/ReturnByMail');
    expect(p.merchantReturnDays).toBe(30);
  });

  // Decir que no se aceptan es una respuesta completa, y Google la admite. Callarse no.
  it('"no acepto devoluciones" también se publica', () => {
    const p = devolucionSchema(tienda({ devoluciones: { configurado: true, acepta: false } }), {});
    expect(p.returnPolicyCategory).toBe('https://schema.org/MerchantReturnNotPermitted');
    expect(p.merchantReturnDays).toBeUndefined();
    expect(p.returnFees).toBeUndefined();
  });

  it('sin país no se publica, aunque esté todo lo demás', () => {
    expect(devolucionSchema(tienda({ negocio: {} }), {})).toBe(null);
  });

  it('el plazo se recorta y lo que no es un número no cuenta', () => {
    expect(ajustesDeDevolucion({ devoluciones: { dias: 99999 } }).dias).toBe(MAX_DIAS_DEVOLUCION);
    expect(ajustesDeDevolucion({ devoluciones: { dias: '7' } }).dias).toBe(7);
    for (const v of ['ocho', -3, 0, null, {}]) {
      expect(ajustesDeDevolucion({ devoluciones: { dias: v } }).dias, String(v)).toBe(0);
    }
  });

  it('un valor raro en los desplegables cae en el más conservador', () => {
    const d = ajustesDeDevolucion({ devoluciones: { quienPaga: 'el vecino', donde: 'la luna' } });
    expect(d.quienPaga).toBe('cliente');
    expect(d.donde).toBe('tienda');
  });
});

describe('el envío', () => {
  it('con el interruptor apagado no se declara nada', () => {
    expect(envioSchema(tienda({ envio: { activo: false, zonas: [{ id: 'z', nombre: 'x', precio: 1 }] } }), {})).toEqual([]);
  });

  it('sin zonas tampoco', () => {
    expect(envioSchema(tienda({ envio: { activo: true, zonas: [] } }), {})).toEqual([]);
  });

  it('publica una entrada por zona, con su precio y su región', () => {
    const e = envioSchema(tienda(), {});
    expect(e).toHaveLength(2);
    expect(e[0]).toEqual({
      '@type': 'OfferShippingDetails',
      shippingRate: { '@type': 'MonetaryAmount', value: 250, currency: 'DOP' },
      shippingDestination: { '@type': 'DefinedRegion', addressCountry: 'DO', addressRegion: 'Santo Domingo' },
    });
    expect(e[1].shippingRate.value).toBe(450);
    expect(e[1].shippingDestination.addressRegion).toBe('Santiago');
  });

  // El precio que se publica tiene que ser EL MISMO que cobra el checkout. Si dijeran cosas
  // distintas, el cliente vería un precio en Google y pagaría otro al final.
  it('el precio publicado es el de la zona, tal cual', () => {
    const s = tienda({ envio: { activo: true, zonas: [{ id: 'z', nombre: 'Azua', precio: 0 }] } });
    expect(envioSchema(s, {})[0].shippingRate.value).toBe(0);
  });

  // No es un envío de coste cero: es no enviar. Declararlo como zona gratis haría creer que
  // llevamos el producto gratis a cualquier parte.
  it('el retiro en tienda no se declara como envío', () => {
    const e = envioSchema(tienda({ envio: { activo: true, retiroEnTienda: true, zonas: [{ id: 'z', nombre: 'Santo Domingo', precio: 250 }] } }), {});
    expect(e).toHaveLength(1);
    expect(e[0].shippingRate.value).toBe(250);
  });

  it('sin país o sin moneda reconocible no se declara nada', () => {
    expect(envioSchema(tienda({ negocio: {} }), {})).toEqual([]);
    expect(envioSchema(tienda({ currency: 'pesitos' }), {})).toEqual([]);
  });

  it('el plazo se declara solo si el dueño lo puso', () => {
    expect(envioSchema(tienda(), {})[0].deliveryTime).toBeUndefined();
    const conPlazo = tienda();
    conPlazo.envio.diasMin = 1;
    conPlazo.envio.diasMax = 3;
    expect(envioSchema(conPlazo, {})[0].deliveryTime).toEqual({
      '@type': 'ShippingDeliveryTime',
      transitTime: { '@type': 'QuantitativeValue', minValue: 1, maxValue: 3, unitCode: 'DAY' },
    });
  });

  it('un solo número de días vale como plazo, y al revés no se cruza', () => {
    const uno = tienda(); uno.envio.diasMax = 5;
    expect(envioSchema(uno, {})[0].deliveryTime.transitTime).toMatchObject({ minValue: 5, maxValue: 5 });
    // Puesto al revés —de 9 a 2— no se publica "de 9 a 2", que no significa nada.
    const revés = tienda(); revés.envio.diasMin = 9; revés.envio.diasMax = 2;
    const t = envioSchema(revés, {})[0].deliveryTime.transitTime;
    expect(t.minValue).toBeLessThanOrEqual(t.maxValue);
  });

  it('una zona sin nombre no se publica: no se sabe a dónde', () => {
    const s = tienda({ envio: { activo: true, zonas: [{ id: 'a', nombre: '', precio: 100 }, { id: 'b', nombre: 'Santiago', precio: 200 }] } });
    expect(envioSchema(s, {})).toHaveLength(1);
  });
});

describe('el espejo del navegador limpia igual', () => {
  it('ajustesDeDevolucion dice lo mismo en los dos lados', async () => {
    const cliente = await import('../../src/lib/politicas.js');
    for (const d of [
      undefined, {}, { configurado: true }, { configurado: true, acepta: true, dias: 7 },
      { configurado: true, acepta: true, dias: '30', quienPaga: 'tienda', donde: 'correo' },
      { configurado: true, dias: 99999, quienPaga: 'nadie', donde: 'x' },
    ]) {
      expect(cliente.ajustesDeDevolucion({ devoluciones: d }), JSON.stringify(d))
        .toEqual(ajustesDeDevolucion({ devoluciones: d }));
    }
  });

  it('los topes y las opciones son los mismos', async () => {
    const cliente = await import('../../src/lib/politicas.js');
    const servidor = require('./politicas.cjs');
    expect(cliente.MAX_DIAS_DEVOLUCION).toBe(servidor.MAX_DIAS_DEVOLUCION);
    expect(cliente.QUIEN_PAGA).toEqual(servidor.QUIEN_PAGA);
    expect(cliente.DONDE_DEVOLVER).toEqual(servidor.DONDE_DEVOLVER);
  });
});
