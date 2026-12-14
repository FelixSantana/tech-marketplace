import { describe, it, expect } from 'vitest';
import { createRequire } from 'node:module';
import { tituloDePortada, tituloDeCategoria, tituloDeProducto, LARGO_UTIL } from './titulos';

const require = createRequire(import.meta.url);
const servidor = require('../../api/_lib/titulos.cjs');

const TIENDA = { storeName: 'Synaptic Tech', tagline: 'Tecnología al alcance de tu bolsillo' };

describe('tituloDePortada', () => {
  it('usa el lema, que dice mas que la palabra Catalogo', () => {
    expect(tituloDePortada(TIENDA)).toBe('Synaptic Tech — Tecnología al alcance de tu bolsillo');
  });
  it('sin lema se queda con Catalogo', () => {
    expect(tituloDePortada({ storeName: 'Synaptic Tech' })).toBe('Synaptic Tech — Catálogo');
  });
  // Un lema largo dejaria un titulo que Google corta justo donde esta el nombre de la tienda.
  it('descarta un lema que no cabe', () => {
    const largo = tituloDePortada({ storeName: 'Tienda', tagline: 'a'.repeat(120) });
    expect(largo).toBe('Tienda — Catálogo');
  });
  it('sin nombre puesto usa el de por defecto', () => {
    expect(tituloDePortada({})).toBe('Mi tienda — Catálogo');
    expect(tituloDePortada(null)).toBe('Mi tienda — Catálogo');
  });
});

describe('tituloDeCategoria', () => {
  // La categoria primero: es la palabra que la persona escribio en el buscador.
  it('pone la categoria delante', () => {
    expect(tituloDeCategoria('Laptops', TIENDA)).toBe('Laptops — Synaptic Tech');
  });
  it('recorta los espacios', () => {
    expect(tituloDeCategoria('  Monitores  ', TIENDA)).toBe('Monitores — Synaptic Tech');
  });
});

describe('tituloDeProducto', () => {
  // El hueco que esto tapa: "Dell Latitude 3190" no contiene la palabra que la gente escribe.
  it('añade la categoria cuando el nombre no la dice', () => {
    expect(tituloDeProducto({ name: 'Dell Latitude 3190', category: 'Laptops' }, TIENDA))
      .toBe('Dell Latitude 3190 · Laptops — Synaptic Tech');
  });
  it('no la repite si el nombre ya la trae', () => {
    expect(tituloDeProducto({ name: 'Mouse Logitech M170', category: 'Mouse' }, TIENDA))
      .toBe('Mouse Logitech M170 — Synaptic Tech');
  });
  it('tampoco la repite en singular', () => {
    expect(tituloDeProducto({ name: 'Laptop HP ProBook', category: 'Laptops' }, TIENDA))
      .toBe('Laptop HP ProBook — Synaptic Tech');
  });
  it('no la repite aunque cambie el acento o la caja', () => {
    expect(tituloDeProducto({ name: 'Impresión en vinil', category: 'Impresion' }, TIENDA))
      .toBe('Impresión en vinil — Synaptic Tech');
  });
  // Un nombre que ya ocupa el renglon entero no gana nada con la categoria detras: lo que se
  // añadiese quedaria fuera de lo que Google enseña.
  it('no añade la categoria si el nombre ya es largo', () => {
    const p = { name: 'Micrófono Gamer Fantech Leviosa Wave WMCX01 Wireless 2.4GHz', category: 'Accesorios' };
    expect(tituloDeProducto(p, TIENDA)).toBe(`${p.name} — Synaptic Tech`);
    expect(`${p.name} · Accesorios`.length).toBeGreaterThan(LARGO_UTIL);
  });
  it('sin categoria se queda solo con el nombre', () => {
    expect(tituloDeProducto({ name: 'Cable HDMI' }, TIENDA)).toBe('Cable HDMI — Synaptic Tech');
  });
  it('no revienta con un producto a medio llenar', () => {
    expect(() => tituloDeProducto({}, TIENDA)).not.toThrow();
    expect(() => tituloDeProducto(null, null)).not.toThrow();
  });
});

// Si estas dos copias dejan de decir lo mismo, el titulo de la pestaña cambia solo al montar
// React, y lo que Google guarda deja de ser lo que el visitante ve.
describe('la copia del servidor dice lo mismo', () => {
  const productos = [
    { name: 'Dell Latitude 3190', category: 'Laptops' },
    { name: 'Mouse Logitech M170', category: 'Mouse' },
    { name: 'Laptop HP ProBook', category: 'Laptops' },
    { name: 'Cable HDMI' },
    { name: 'Micrófono Gamer Fantech Leviosa Wave WMCX01 Wireless 2.4GHz', category: 'Accesorios' },
    {},
  ];
  const ajustes = [TIENDA, { storeName: 'Synaptic Tech' }, {}, { storeName: 'T', tagline: 'a'.repeat(120) }];

  it('mismo titulo de portada', () => {
    ajustes.forEach((s) => expect(servidor.tituloDePortada(s)).toBe(tituloDePortada(s)));
  });
  it('mismo titulo de categoria', () => {
    ['Laptops', '  Monitores  ', 'ALL IN ONE'].forEach((c) => {
      expect(servidor.tituloDeCategoria(c, TIENDA)).toBe(tituloDeCategoria(c, TIENDA));
    });
  });
  it('mismo titulo de producto', () => {
    productos.forEach((p) => ajustes.forEach((s) => {
      expect(servidor.tituloDeProducto(p, s)).toBe(tituloDeProducto(p, s));
    }));
  });
  it('mismo largo util', () => expect(servidor.LARGO_UTIL).toBe(LARGO_UTIL));
});
