// El encabezado, pintado de verdad. Lo que esta prueba vigila es UNO de sus detalles: cuántos
// h1 pone, que es lo que le dice a Google de qué trata la página.

import { describe, it, expect } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import Header from './Header';

const SETTINGS = { storeName: 'Synaptic Tech', tagline: 'Tecnología al alcance de tu bolsillo' };
const pintar = (extra = {}) => renderToStaticMarkup(
  <Header settings={SETTINGS} theme="dark" onToggleTheme={() => {}} searchTerm="" setSearchTerm={() => {}} onOpenCart={() => {}} {...extra} />,
);
const cuantosH1 = (html) => (html.match(/<h1[\s>]/g) || []).length;

describe('el h1 del encabezado', () => {
  it('en la portada es el nombre de la tienda', () => {
    const html = pintar();
    expect(cuantosH1(html)).toBe(1);
    expect(html).toContain('<h1 class="brand-name">Synaptic Tech</h1>');
  });

  it('en una categoría manda la categoría, y el nombre baja a párrafo', () => {
    const html = pintar({ encabezado: 'Laptops' });
    expect(cuantosH1(html)).toBe(1);
    expect(html).toContain('<h1 class="brand-name">Laptops</h1>');
    expect(html).toContain('Synaptic Tech');
  });

  // En una ficha abierta por su enlace, el h1 de la página es el del producto. Dos h1 en una
  // página no dicen de qué trata, y eso es justo lo que Google leía en las 60 fichas.
  it('en una ficha suelta no pone ninguno, pero el nombre se sigue viendo', () => {
    const html = pintar({ sinTitulo: true });
    expect(cuantosH1(html)).toBe(0);
    expect(html).toContain('<div class="brand-name">Synaptic Tech</div>');
    expect(html).toContain('Tecnología al alcance de tu bolsillo');
  });

  it('sin título gana a la categoría: la ficha manda sobre el filtro que hubiera puesto', () => {
    const html = pintar({ sinTitulo: true, encabezado: 'Laptops' });
    expect(cuantosH1(html)).toBe(0);
  });
});
