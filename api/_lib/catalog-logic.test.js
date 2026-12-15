import { describe, it, expect } from 'vitest';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { catalogVersion, prepareCatalogWrite, bumpVersion, catalogoPublico } = require('./catalog-logic.cjs');

const cat = (version, stock = 5) => ({
  ...(version === undefined ? {} : { version }),
  settings: { storeName: 'X' }, categories: [],
  products: [{ id: 'p1', name: 'Laptop', price: 100, stockQty: stock }],
});

describe('catalogVersion', () => {
  it('trata un catalogo sin version como version 0', () => expect(catalogVersion(cat(undefined))).toBe(0));
  it('lee la version guardada', () => expect(catalogVersion(cat(7))).toBe(7));
  it('ignora valores invalidos', () => {
    for (const v of [-1, 1.5, 'x', null]) expect(catalogVersion({ version: v })).toBe(0);
  });
});

describe('prepareCatalogWrite', () => {
  it('acepta el primer guardado, cuando todavia no hay catalogo', () => {
    expect(prepareCatalogWrite(null, cat(undefined)).version).toBe(1);
  });

  it('acepta guardar sobre la version que el panel cargo, y la sube', () => {
    expect(prepareCatalogWrite(cat(3), cat(3)).version).toBe(4);
  });

  it('acepta el catalogo de produccion de hoy, que no tiene version', () => {
    expect(prepareCatalogWrite(cat(undefined), cat(undefined)).version).toBe(1);
  });

  it('rechaza guardar sobre una copia vieja: es el fallo que revertia el stock', () => {
    // el panel cargo la version 3; mientras tanto completar una orden la subio a 4
    expect(() => prepareCatalogWrite(cat(4, 3), cat(3, 5))).toThrow('CATALOG_CONFLICT');
  });

  it('rechaza a un cliente con codigo viejo que no manda version', () => {
    expect(() => prepareCatalogWrite(cat(2), cat(undefined))).toThrow('CATALOG_CONFLICT');
  });
});

describe('bumpVersion', () => {
  it('sube la version sin tocar el contenido', () => {
    const siguiente = bumpVersion(cat(4, 3));
    expect(siguiente.version).toBe(5);
    expect(siguiente.products[0].stockQty).toBe(3);
  });
  it('arranca en 1 un catalogo sin version', () => expect(bumpVersion(cat(undefined)).version).toBe(1));
});

describe('catalogoPublico', () => {
  // El hallazgo: produccion servia settings.pin —cuatro digitos de una version anterior del
  // panel— a cualquiera que abriera /api/catalog, que es un GET sin token porque la tienda
  // tiene que poder pintarse sin iniciar sesion.
  it('no publica el pin', () => {
    const salida = catalogoPublico({ settings: { storeName: 'X', pin: '1234' }, products: [] });
    expect(salida.settings.pin).toBeUndefined();
    expect('pin' in salida.settings).toBe(false);
  });

  it('deja intacto todo lo demás de los ajustes', () => {
    const entrada = { settings: { storeName: 'X', whatsapp: '809', envio: { costo: 200 }, pin: '1234' }, products: [{ id: 'p1' }], reservas: { p1: 2 } };
    const salida = catalogoPublico(entrada);
    expect(salida.settings.storeName).toBe('X');
    expect(salida.settings.whatsapp).toBe('809');
    expect(salida.settings.envio).toEqual({ costo: 200 });
    expect(salida.products).toEqual([{ id: 'p1' }]);
    expect(salida.reservas).toEqual({ p1: 2 });
  });

  it('no modifica el objeto que recibe', () => {
    const entrada = { settings: { pin: '1234' } };
    catalogoPublico(entrada);
    expect(entrada.settings.pin).toBe('1234');
  });

  it('aguanta un catalogo sin ajustes', () => {
    expect(catalogoPublico(null)).toBeNull();
    expect(catalogoPublico({ products: [] })).toEqual({ products: [] });
  });
});

// Que el pin deje de publicarse no puede significar que se borre.
//
// El panel lee el mismo GET y guarda lo que leyo. Desde que la lectura no trae el pin, el
// guardado tampoco lo manda, asi que sin esto el primer cambio de ajustes lo habria borrado del
// almacen. Dejar de publicar un dato del dueño es cosa nuestra; borrarselo no.
describe('prepareCatalogWrite y los ajustes internos', () => {
  it('conserva el pin guardado cuando el panel no lo manda', () => {
    const guardado = { version: 1, settings: { storeName: 'X', pin: '1234' }, products: [] };
    const entrante = { version: 1, settings: { storeName: 'Y' }, products: [] };
    const siguiente = prepareCatalogWrite(guardado, entrante);
    expect(siguiente.settings.pin).toBe('1234');
    expect(siguiente.settings.storeName).toBe('Y');
    expect(siguiente.version).toBe(2);
  });

  it('respeta un pin nuevo si alguna vez se manda uno', () => {
    const guardado = { version: 1, settings: { pin: '1234' }, products: [] };
    const entrante = { version: 1, settings: { pin: '9999' }, products: [] };
    expect(prepareCatalogWrite(guardado, entrante).settings.pin).toBe('9999');
  });

  it('no inventa un pin donde no habia', () => {
    const siguiente = prepareCatalogWrite({ version: 1, settings: { storeName: 'X' }, products: [] }, { version: 1, settings: { storeName: 'Y' }, products: [] });
    expect('pin' in siguiente.settings).toBe(false);
  });

  it('sigue sin guardar nada sobre una copia vieja', () => {
    const guardado = { version: 4, settings: { pin: '1234' }, products: [] };
    expect(() => prepareCatalogWrite(guardado, { version: 3, settings: {}, products: [] })).toThrow('CATALOG_CONFLICT');
  });
});
