import { describe, it, expect } from 'vitest';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { negocioSchema, valeLaPenaPublicar } = require('./negocio-schema.cjs');

const COMPLETO = {
  storeName: 'Repuestos La Romana',
  currency: 'RD$',
  tagline: 'Todo para tu moto',
  whatsapp: '18095551234',
  logo: 'https://blob.example.com/logo.jpg',
  negocio: {
    rnc: '1-31-12345-6',
    direccion: 'Av. Duarte 10, La Romana',
    horario: 'Lun a Sáb · 9:00 AM a 6:00 PM',
    correo: 'ventas@repuestos.com.do',
    cobertura: 'Entrega en todo el país',
    pais: 'DO',
    pagos: ['Efectivo', 'Transferencia'],
  },
};

describe('negocioSchema', () => {
  it('traduce lo que el dueño puso en Ajustes', () => {
    const s = negocioSchema(COMPLETO, 'https://tienda.com.do');
    expect(s['@type']).toBe('Store');
    expect(s.name).toBe('Repuestos La Romana');
    expect(s.telephone).toBe('+18095551234');
    expect(s.email).toBe('ventas@repuestos.com.do');
    // El horario ya no se copia tal cual: se interpreta. Ver horario.js.
    expect(s.openingHoursSpecification).toEqual({
      '@type': 'OpeningHoursSpecification',
      dayOfWeek: ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'],
      opens: '09:00', closes: '18:00',
    });
    expect(s.taxID).toBe('1-31-12345-6');
    expect(s.address.streetAddress).toBe('Av. Duarte 10, La Romana');
    expect(s.address.addressCountry).toBe('DO');
    expect(s.url).toBe('https://tienda.com.do');
    expect(s.logo).toBe('https://blob.example.com/logo.jpg');
    expect(s.paymentAccepted).toBe('Efectivo, Transferencia');
  });

  // Lo mismo que hace negocio.js en el pie: un dato que no existe no se inventa. Y Google penaliza
  // los datos estructurados que no se corresponden con lo que se ve en la pagina.
  it('no publica los campos que están vacíos', () => {
    const s = negocioSchema({ storeName: 'Tienda', whatsapp: '18090000000' }, 'https://x.do');
    expect(s.name).toBe('Tienda');
    expect('taxID' in s).toBe(false);
    expect('email' in s).toBe(false);
    expect('openingHoursSpecification' in s).toBe(false);
    // Sin direccion y sin pais no hay nada que decir de donde esta: antes salia una direccion
    // vacia con el pais 'DO' escrito a mano dentro, que era de esta tienda y de ninguna otra.
    expect('address' in s).toBe(false);
  });

  // El pais sale de Ajustes, como la moneda. Una direccion sin pais es incompleta; una
  // direccion en el pais equivocado es falsa, y eso es lo que hacia la version de antes en
  // cualquier tienda que no fuera dominicana.
  it('el país sale de los ajustes y no de dentro del código', () => {
    const espana = negocioSchema({ ...COMPLETO, negocio: { ...COMPLETO.negocio, pais: 'ES' } }, 'https://x.es');
    expect(espana.address.addressCountry).toBe('ES');
    const sinPais = negocioSchema({ ...COMPLETO, negocio: { ...COMPLETO.negocio, pais: '' } }, 'https://x.do');
    expect(sinPais.address.streetAddress).toBe('Av. Duarte 10, La Romana');
    expect('addressCountry' in sinPais.address).toBe(false);
  });

  it('descarta un logo incrustado, que no es una URL que Google pueda pedir', () => {
    const s = negocioSchema({ ...COMPLETO, logo: 'data:image/png;base64,AAA' }, 'https://x.do');
    expect('logo' in s).toBe(false);
    expect('image' in s).toBe(false);
  });

  it('el teléfono sale en formato internacional, sin signos', () => {
    const s = negocioSchema({ storeName: 'T', whatsapp: '+1 (809) 555-1234' }, 'https://x.do');
    expect(s.telephone).toBe('+18095551234');
  });

  it('no revienta con un catálogo recién instalado', () => {
    for (const vacio of [{}, null, undefined]) {
      expect(() => negocioSchema(vacio, 'https://x.do')).not.toThrow();
    }
  });

  // Acaba dentro de un <script> en el head: tiene que poder convertirse a texto.
  it('es serializable', () => {
    expect(() => JSON.stringify(negocioSchema(COMPLETO, 'https://x.do'))).not.toThrow();
  });
});

describe('valeLaPenaPublicar', () => {
  it('con nombre y alguna forma de contacto, sí', () => {
    expect(valeLaPenaPublicar(COMPLETO)).toBe(true);
    expect(valeLaPenaPublicar({ storeName: 'T', whatsapp: '18090000000' })).toBe(true);
    expect(valeLaPenaPublicar({ storeName: 'T', negocio: { direccion: 'Calle 1' } })).toBe(true);
  });

  // Un bloque vacio es peor que ninguno: Google lo lee como datos incompletos.
  it('una tienda recién instalada no publica nada', () => {
    for (const vacio of [{}, null, undefined, { storeName: 'T' }, { storeName: '', whatsapp: '18090000000' }]) {
      expect(valeLaPenaPublicar(vacio)).toBe(false);
    }
  });
});

// Un RNC de ceros es el marcador que deja un campo sin llenar, no un RNC. La tienda de verdad lo
// lleva asi desde que se instalo, y en el HTML servido pasa a ser lo primero que Google lee.
describe('el RNC de relleno', () => {
  it('no se publica si son todo ceros', () => {
    const s = negocioSchema({ ...COMPLETO, negocio: { ...COMPLETO.negocio, rnc: '000000000000' } }, 'https://x.do');
    expect('taxID' in s).toBe(false);
  });

  it('tampoco con guiones entre los ceros', () => {
    const s = negocioSchema({ ...COMPLETO, negocio: { ...COMPLETO.negocio, rnc: '0-00-00000-0' } }, 'https://x.do');
    expect('taxID' in s).toBe(false);
  });

  it('pero uno de verdad sí', () => {
    const s = negocioSchema(COMPLETO, 'https://x.do');
    expect(s.taxID).toBe('1-31-12345-6');
  });
});

// Entre cuanto y cuanto se compra aqui. Google lo pide de una empresa local, y aqui no se
// inventa: sale de los precios que el catalogo tiene publicados de verdad.
describe('el rango de precios', () => {
  const con = (productos) => negocioSchema(COMPLETO, 'https://x.do', productos);

  it('va del mas barato al mas caro', () => {
    expect(con([{ price: 1200 }, { price: 95000 }, { price: 5500 }]).priceRange).toBe('RD$ 1,200 - RD$ 95,000');
  });

  it('mira dentro de las variantes, que es donde esta el precio de verdad', () => {
    const r = con([{ price: 0, variants: [{ price: 18000 }, { price: 22000 }] }, { price: 500 }]);
    expect(r.priceRange).toBe('RD$ 500 - RD$ 22,000');
  });

  // Un producto "a consultar" vale 0 en los datos. Contarlo diria que la tienda empieza en
  // cero, que es justo lo que no significa.
  it('lo que no tiene precio puesto no cuenta', () => {
    expect(con([{ price: 0 }, { price: 3000 }]).priceRange).toBe('RD$ 3,000');
    expect('priceRange' in con([{ price: 0 }, { price: 0 }])).toBe(false);
  });

  it('sin productos no se declara', () => {
    expect('priceRange' in con([])).toBe(false);
    expect('priceRange' in negocioSchema(COMPLETO, 'https://x.do')).toBe(false);
  });

  it('usa la moneda de la tienda, no una escrita a mano', () => {
    const enDolares = negocioSchema({ ...COMPLETO, currency: 'US$' }, 'https://x.do', [{ price: 99 }]);
    expect(enDolares.priceRange).toBe('US$ 99');
  });
});
