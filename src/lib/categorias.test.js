import { describe, it, expect } from 'vitest';
import { createRequire } from 'node:module';
import { slugCategoria, rutaCategoria, categoriasDeProductos, categoriasOrdenadas, buscarCategoria, productosDeCategoria } from './categorias';

const require = createRequire(import.meta.url);
const servidor = require('../../api/_lib/categorias.cjs');

const productos = [
  { id: 'p_1', name: 'Dell Latitude 3190', category: 'Laptops' },
  { id: 'p_2', name: 'HP ProBook', category: 'Laptops' },
  { id: 'p_3', name: 'Mouse Logitech', category: 'Mouse' },
  { id: 'p_4', name: 'HP 200 G4', category: 'ALL IN ONE' },
  { id: 'p_5', name: 'Instalación de Windows', category: '' },
  { id: 'p_6', name: 'Sin categoría ninguna' },
];

describe('slugCategoria', () => {
  it('pasa el nombre a guiones y minusculas', () => expect(slugCategoria('Laptops')).toBe('laptops'));
  it('junta los espacios de un nombre de varias palabras', () => expect(slugCategoria('ALL IN ONE')).toBe('all-in-one'));
  it('quita acentos', () => expect(slugCategoria('Impresión')).toBe('impresion'));
  it('no deja guiones al principio ni al final', () => expect(slugCategoria('  --Redes--  ')).toBe('redes'));
  it('un nombre sin letras ni numeros deja el slug vacio', () => expect(slugCategoria('¿¿??')).toBe(''));
  it('tolera nulo', () => {
    expect(slugCategoria(null)).toBe('');
    expect(slugCategoria(undefined)).toBe('');
  });
  // Un nombre larguisimo recortado por la mitad puede quedar con el guion al final; ese guion
  // suelto en una URL es feo y ademas haria que el slug guardado y el recalculado no coincidan.
  it('no deja el guion que suelta el recorte', () => {
    const largo = slugCategoria('Accesorios para computadoras de escritorio y portatiles varias');
    expect(largo.length).toBeLessThanOrEqual(40);
    expect(largo.endsWith('-')).toBe(false);
  });
});

describe('rutaCategoria', () => {
  it('arma la ruta completa', () => expect(rutaCategoria('ALL IN ONE')).toBe('/c/all-in-one'));
});

describe('categoriasDeProductos', () => {
  it('devuelve cada categoria una sola vez, con su cuenta', () => {
    expect(categoriasDeProductos(productos)).toEqual([
      { nombre: 'Laptops', slug: 'laptops', cuantos: 2 },
      { nombre: 'Mouse', slug: 'mouse', cuantos: 1 },
      { nombre: 'ALL IN ONE', slug: 'all-in-one', cuantos: 1 },
    ]);
  });
  // El orden es el del catalogo y no el alfabetico a proposito: es el mismo que usan los
  // botones de la tienda, y si no coincidieran pareceria que la pagina se reacomoda sola.
  it('respeta el orden de aparicion', () => {
    expect(categoriasDeProductos(productos).map((c) => c.nombre)).toEqual(['Laptops', 'Mouse', 'ALL IN ONE']);
  });
  it('se salta los productos sin categoria', () => {
    expect(categoriasDeProductos(productos).some((c) => c.nombre === '')).toBe(false);
  });
  it('se salta la categoria que no deja slug', () => {
    expect(categoriasDeProductos([{ id: 'x', category: '###' }])).toEqual([]);
  });
  it('tolera que no haya productos', () => {
    expect(categoriasDeProductos(null)).toEqual([]);
    expect(categoriasDeProductos([])).toEqual([]);
  });
});

describe('buscarCategoria', () => {
  it('devuelve el nombre tal cual lo escribio el dueño', () => {
    expect(buscarCategoria(productos, 'all-in-one')).toBe('ALL IN ONE');
  });
  it('tolera la ruta con el prefijo /c/', () => expect(buscarCategoria(productos, '/c/laptops')).toBe('Laptops'));
  it('ignora lo que venga despues de ? o #', () => {
    expect(buscarCategoria(productos, 'laptops?utm=whatsapp')).toBe('Laptops');
  });
  it('acepta que se escriba con acentos o mayusculas en la URL', () => {
    expect(buscarCategoria(productos, 'LAPTOPS')).toBe('Laptops');
  });
  it('devuelve null si esa categoria no existe en este catalogo', () => {
    expect(buscarCategoria(productos, 'televisores')).toBeNull();
  });
  it('devuelve null con slug vacio', () => {
    expect(buscarCategoria(productos, '')).toBeNull();
    expect(buscarCategoria(productos, '/c/')).toBeNull();
    expect(buscarCategoria(productos, undefined)).toBeNull();
  });
});

describe('productosDeCategoria', () => {
  it('filtra por el nombre exacto', () => {
    expect(productosDeCategoria(productos, 'Laptops').map((p) => p.id)).toEqual(['p_1', 'p_2']);
  });
  it('no mezcla categorias', () => {
    expect(productosDeCategoria(productos, 'Mouse').map((p) => p.id)).toEqual(['p_3']);
  });
  it('tolera que no haya productos', () => expect(productosDeCategoria(null, 'Laptops')).toEqual([]));
});

// Si estas dos copias dejan de decir lo mismo, el mapa del sitio anuncia direcciones que la
// portada no sabe resolver.
describe('la copia del servidor dice lo mismo', () => {
  const nombres = ['Laptops', 'ALL IN ONE', 'Impresión', '  --Redes--  ', '¿¿??', 'Accesorios para computadoras de escritorio y portatiles varias', ''];
  it('mismo slug para cada nombre', () => {
    nombres.forEach((n) => expect(servidor.slugCategoria(n)).toBe(slugCategoria(n)));
  });
  it('misma ruta', () => {
    nombres.forEach((n) => expect(servidor.rutaCategoria(n)).toBe(rutaCategoria(n)));
  });
  it('misma lista de categorias', () => {
    expect(servidor.categoriasDeProductos(productos)).toEqual(categoriasDeProductos(productos));
  });
  it('misma busqueda', () => {
    ['laptops', '/c/all-in-one', 'televisores', ''].forEach((s) => {
      expect(servidor.buscarCategoria(productos, s)).toBe(buscarCategoria(productos, s));
    });
  });
  it('mismo filtro', () => {
    expect(servidor.productosDeCategoria(productos, 'Laptops')).toEqual(productosDeCategoria(productos, 'Laptops'));
  });
});

describe('el orden de la columna de categorías', () => {
  const surtido = [
    { id: 'a', name: 'A', category: 'Redes' },
    { id: 'b', name: 'B', category: 'Mouse' },
    { id: 'c', name: 'C', category: 'Mouse' },
    { id: 'd', name: 'D', category: 'Cables' },
    { id: 'e', name: 'E', category: 'Mouse' },
    { id: 'f', name: 'F', category: 'Cables' },
    { id: 'g', name: 'G', category: 'Audio' },
  ];

  it('pone delante la que más productos tiene', () => {
    expect(categoriasOrdenadas(surtido).map((c) => c.nombre)).toEqual(['Mouse', 'Cables', 'Audio', 'Redes']);
  });

  // Audio y Redes tienen un producto cada una. Sin desempate quedarian en el orden en que
  // estan guardadas, y ese orden cambia cada vez que se edita el catalogo: los enlaces
  // bailarian de sitio entre una visita y la siguiente.
  it('desempata por nombre, no por el orden en que estén guardadas', () => {
    const alReves = categoriasOrdenadas(surtido.slice().reverse()).map((c) => c.nombre);
    expect(alReves).toEqual(['Mouse', 'Cables', 'Audio', 'Redes']);
  });

  it('se lleva la cuenta de cada una', () => {
    expect(categoriasOrdenadas(surtido).map((c) => c.cuantos)).toEqual([3, 2, 1, 1]);
  });

  it('no inventa categorías cuando no hay productos', () => {
    expect(categoriasOrdenadas([])).toEqual([]);
    expect(categoriasOrdenadas(null)).toEqual([]);
  });

  // Si los dos lados ordenaran distinto, la columna se reacomodaria sola al montar React.
  it('el servidor ordena exactamente igual que la tienda', () => {
    for (const lista of [surtido, surtido.slice().reverse(), productos, []]) {
      expect(servidor.categoriasOrdenadas(lista)).toEqual(categoriasOrdenadas(lista));
    }
  });
});
