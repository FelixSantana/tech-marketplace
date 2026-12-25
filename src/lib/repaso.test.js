import { describe, it, expect } from 'vitest';
import { faltaDe, pendientesDeRepaso, cuentaDeRepaso, cambiosDeRepaso, MAX_DESCRIPCION } from './repaso';

const prod = (id, extra = {}) => ({ id, name: `Producto ${id}`, ...extra });
const completo = (id) => prod(id, { description: 'Algo', estado: { nivel: 'nuevo', nota: '' } });

describe('qué le falta a un producto', () => {
  it('ve el hueco en la descripción y en el estado', () => {
    expect(faltaDe(prod('a'))).toEqual({ descripcion: true, estado: true });
    expect(faltaDe(completo('b'))).toEqual({ descripcion: false, estado: false });
  });

  it('un espacio en blanco no es una descripción', () => {
    expect(faltaDe(prod('a', { description: '   \n ' })).descripcion).toBe(true);
  });

  it('un nivel inventado no cuenta como estado', () => {
    expect(faltaDe(prod('a', { estado: { nivel: 'impecable' } })).estado).toBe(true);
    expect(faltaDe(prod('a', { estado: { nivel: 'con-detalles' } })).estado).toBe(false);
  });

  // Un servicio no es un aparato usado: no tiene estado de conservacion. Pero sí tiene que
  // decir en qué consiste.
  it('a un servicio no se le pide estado, pero sí descripción', () => {
    expect(faltaDe(prod('s', { esServicio: true }))).toEqual({ descripcion: true, estado: false });
  });

  it('aguanta lo que no es un producto', () => {
    for (const v of [null, undefined, {}, 'x']) expect(() => faltaDe(v)).not.toThrow();
  });
});

describe('la lista de pendientes', () => {
  const catalogo = [
    completo('ok'),
    prod('sin-desc', { estado: { nivel: 'nuevo' } }),
    prod('sin-estado', { description: 'Algo' }),
    prod('sin-nada'),
    prod('servicio', { esServicio: true, description: 'Mantenimiento' }),
  ];

  it('solo salen los que les falta algo, en el orden del catálogo', () => {
    expect(pendientesDeRepaso(catalogo).map((p) => p.id)).toEqual(['sin-desc', 'sin-estado', 'sin-nada']);
  });

  it('cuenta cada hueco por separado', () => {
    expect(cuentaDeRepaso(catalogo)).toEqual({ total: 3, descripcion: 2, estado: 2 });
  });

  it('sin pendientes la lista está vacía', () => {
    expect(pendientesDeRepaso([completo('a'), completo('b')])).toEqual([]);
    expect(cuentaDeRepaso([])).toEqual({ total: 0, descripcion: 0, estado: 0 });
  });

  it('no se rompe con un catálogo raro', () => {
    for (const v of [null, undefined, [null, {}, 'x']]) expect(() => pendientesDeRepaso(v)).not.toThrow();
  });
});

describe('lo que se guarda', () => {
  const catalogo = [prod('a'), prod('b'), completo('c')];

  it('solo los productos que de verdad se llenaron', () => {
    const c = cambiosDeRepaso(catalogo, { a: { descripcion: 'Un cable HDMI', estado: 'nuevo' } });
    expect([...c.keys()]).toEqual(['a']);
    expect(c.get('a')).toEqual({ description: 'Un cable HDMI', estado: { nivel: 'nuevo', nota: '' } });
  });

  it('un campo dejado en blanco no se guarda', () => {
    const c = cambiosDeRepaso(catalogo, { a: { descripcion: '  ', estado: '' }, b: { estado: 'muy-bueno' } });
    expect([...c.keys()]).toEqual(['b']);
    expect(c.get('b')).toEqual({ estado: { nivel: 'muy-bueno', nota: '' } });
  });

  // Esta pantalla es para llenar huecos. Si algo ya estaba escrito, no se toca ni por error.
  it('no pisa lo que el producto ya tenía', () => {
    const c = cambiosDeRepaso(catalogo, { c: { descripcion: 'Otra cosa', estado: 'con-detalles' } });
    expect(c.size).toBe(0);
  });

  // El nivel sin la nota es marketing; la nota es lo que convence. Si el dueño ya habia
  // escrito la nota sin elegir nivel, poner el nivel no puede borrarsela.
  it('conserva la nota de estado que ya estaba escrita', () => {
    const conNota = [prod('n', { estado: { nivel: '', nota: 'Batería 87%. Marca en la tapa.' } })];
    const c = cambiosDeRepaso(conNota, { n: { estado: 'muy-bueno' } });
    expect(c.get('n').estado).toEqual({ nivel: 'muy-bueno', nota: 'Batería 87%. Marca en la tapa.' });
  });

  it('un nivel que no existe se ignora', () => {
    expect(cambiosDeRepaso(catalogo, { a: { estado: 'impecable' } }).size).toBe(0);
  });

  it('la descripción se recorta al máximo', () => {
    const c = cambiosDeRepaso(catalogo, { a: { descripcion: 'x'.repeat(MAX_DESCRIPCION + 500) } });
    expect(c.get('a').description).toHaveLength(MAX_DESCRIPCION);
  });

  it('aguanta que no se haya tecleado nada', () => {
    for (const v of [null, undefined, {}]) expect(cambiosDeRepaso(catalogo, v).size).toBe(0);
  });
});
