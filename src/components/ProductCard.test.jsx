// La tarjeta, renderizada de verdad.
//
// No hay librería de pruebas de componentes en el proyecto, pero react-dom ya está instalado y
// su renderToStaticMarkup basta para esto: pinta el componente a HTML en Node, sin navegador. No
// sirve para clics, pero sí para lo que esta prueba vigila, que es lo que la tarjeta DICE.

import { describe, it, expect } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import ProductCard from './ProductCard';

const SETTINGS = { currency: 'RD$', whatsapp: '18095551234' };
const BASE = { id: 'p1', name: 'Monitor Dahua 22"', category: 'Monitores', price: 7950, stockQty: 4 };

const pintar = (product) => renderToStaticMarkup(
  <ProductCard product={product} settings={SETTINGS} onOpenDetail={() => {}} onAddCart={() => {}} onOrderWhatsApp={() => {}} />,
);

describe('el botón de la tarjeta', () => {
  it('invita a comprar cuando no hay variantes', () => {
    expect(pintar(BASE)).toContain('Añadir al carrito');
  });

  it('manda a elegir cuando hay varias variantes', () => {
    const html = pintar({
      ...BASE, variantAxis: 'Capacidad',
      variants: [{ id: 'a', label: '8GB', price: 7950, stockQty: 2 }, { id: 'b', label: '16GB', price: 9950, stockQty: 1 }],
    });
    expect(html).toContain('Ver opciones');
    expect(html).toContain('2 opciones de Capacidad');
    // Con dos precios distintos el mínimo es un "desde" de verdad.
    expect(html).toContain('desde ');
  });

  it('con una sola variante compra directo, sin mandar a elegir nada', () => {
    const html = pintar({
      ...BASE, variantAxis: 'Color',
      variants: [{ id: 'a', label: 'Negro', price: 7950, stockQty: 3 }],
    });
    expect(html).toContain('Añadir al carrito');
    expect(html).not.toContain('Ver opciones');
    // Y sin "desde": no hay nada más barato detrás de ese precio.
    expect(html).not.toContain('desde ');
    // La variante se nombra, que es lo que el cliente quería saber.
    expect(html).toContain('Color: Negro');
    expect(html).not.toContain('1 opción de');
  });

  it('no promete nada que no pueda cumplir', () => {
    expect(pintar({ ...BASE, stockQty: 0 })).toContain('Agotado');
    expect(pintar({ ...BASE, price: 0 })).toContain('Sin precio aún');
  });
});

// La portada pintaba las 60 fotos de golpe y ninguna diferida: 62 peticiones compitiendo con
// lo que el visitante sí está mirando, que son las primeras filas.
describe('cuándo se carga la foto', () => {
  const conFoto = { ...BASE, images: ['https://x.do/a.jpg'] };
  const enPosicion = (i) => renderToStaticMarkup(
    <ProductCard product={conFoto} posicion={i} settings={SETTINGS} onOpenDetail={() => {}} onAddCart={() => {}} onOrderWhatsApp={() => {}} />,
  );

  it('las de arriba se cargan de inmediato', () => {
    // Una foto de la primera fila que el navegador decide cargar tarde es una foto que
    // aparece tarde, y esa es la primera impresión de la tienda.
    for (const i of [0, 3, 7]) expect(enPosicion(i), `posición ${i}`).toContain('loading="eager"');
  });

  it('el resto espera a acercarse', () => {
    for (const i of [8, 30, 59]) expect(enPosicion(i), `posición ${i}`).toContain('loading="lazy"');
  });

  it('sin posición se trata como la primera, que es lo prudente', () => {
    expect(renderToStaticMarkup(
      <ProductCard product={conFoto} settings={SETTINGS} onOpenDetail={() => {}} onAddCart={() => {}} onOrderWhatsApp={() => {}} />,
    )).toContain('loading="eager"');
  });

  it('una tarjeta sin foto no dice nada de cargas', () => {
    expect(renderToStaticMarkup(
      <ProductCard product={BASE} posicion={20} settings={SETTINGS} onOpenDetail={() => {}} onAddCart={() => {}} onOrderWhatsApp={() => {}} />,
    )).not.toContain('loading=');
  });
});
