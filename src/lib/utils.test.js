import { describe, it, expect } from 'vitest';
import { createRequire } from 'node:module';
import { normalizePhone, buildOrderWaLink, EMOJI_GRUPOS, EMOJI_PICKS, tieneTransparencia, formatoDeImagen, CALIDAD_JPEG } from './utils';

const require = createRequire(import.meta.url);
// Lo que el panel produce tiene que ser algo que el servidor acepte: se comprueba contra el
// modulo de verdad, no contra una lista copiada aqui que podria quedarse vieja.
const servidorUpload = require('../../api/_lib/upload-logic.cjs');

const settings = { storeName: 'Synaptic Tech', currency: 'RD$', whatsapp: '+1 857 364 1479' };
const mouse = { id: 'p1', name: 'Mouse inalámbrico', price: 1200 };
const laptop = {
  id: 'p2', name: 'Laptop Ryzen 5', price: 18000, variantAxis: 'Capacidad',
  variants: [{ id: 'v1', label: '256GB SSD', price: 18000, stockQty: 3 }, { id: 'v2', label: '512GB SSD', price: 22000, stockQty: 1 }],
};

const mensajeDe = (url) => decodeURIComponent(url.split('text=')[1]);

describe('normalizePhone', () => {
  it('deja solo digitos', () => expect(normalizePhone('+1 857 364 1479')).toBe('18573641479'));
  it('antepone 1 a un numero local de 10 digitos', () => expect(normalizePhone('8093641479')).toBe('18093641479'));
});

describe('buildOrderWaLink', () => {
  it('apunta al numero de la tienda ya normalizado', () => {
    expect(buildOrderWaLink([{ product: mouse, qty: 1 }], settings)).toMatch(/^https:\/\/wa\.me\/18573641479\?text=/);
  });

  it('lista producto, cantidad y subtotal', () => {
    const msg = mensajeDe(buildOrderWaLink([{ product: mouse, qty: 2 }], settings));
    expect(msg).toContain('• Mouse inalámbrico x2 — RD$ 2,400');
    expect(msg).toContain('Total: RD$ 2,400');
  });

  it('nombra la variante y usa SU precio, no el del producto', () => {
    const msg = mensajeDe(buildOrderWaLink([{ product: laptop, qty: 1, variantId: 'v2' }], settings));
    expect(msg).toContain('• Laptop Ryzen 5 (Capacidad: 512GB SSD) x1 — RD$ 22,000');
    expect(msg).not.toContain('18,000');
  });

  it('trata dos variantes del mismo producto como lineas distintas', () => {
    const msg = mensajeDe(buildOrderWaLink([
      { product: laptop, qty: 1, variantId: 'v1' },
      { product: laptop, qty: 1, variantId: 'v2' },
    ], settings));
    expect(msg).toContain('256GB SSD');
    expect(msg).toContain('512GB SSD');
    expect(msg).toContain('Total: RD$ 40,000');
  });

  it('suma el total de varias lineas', () => {
    const msg = mensajeDe(buildOrderWaLink([{ product: mouse, qty: 2 }, { product: laptop, qty: 1, variantId: 'v1' }], settings));
    expect(msg).toContain('Total: RD$ 20,400');
  });

  it('sobrevive al ida y vuelta de la codificacion, con saltos de linea y acentos', () => {
    const url = buildOrderWaLink([{ product: mouse, qty: 1 }], settings);
    const msg = mensajeDe(url);
    expect(msg).toContain('\n');
    expect(msg).toContain('¿Está todo disponible?');
    expect(url).not.toContain(' ');
  });
});

describe('buildOrderWaLink con entrega', () => {
  const entregaDomicilio = { modo: 'domicilio', zonaNombre: 'Santo Domingo', direccion: 'Calle 10 #5, Los Jardines', costo: 250 };

  it('sin entrega configurada, el mensaje queda como antes', () => {
    const msg = mensajeDe(buildOrderWaLink([{ product: mouse, qty: 1 }], settings));
    expect(msg).not.toContain('Envío');
    expect(msg).toContain('Total: RD$ 1,200');
  });

  it('a domicilio: nombra la zona, la direccion y cobra el envio en el total', () => {
    const msg = mensajeDe(buildOrderWaLink([{ product: mouse, qty: 1 }], settings, entregaDomicilio));
    expect(msg).toContain('Entrega a domicilio — Santo Domingo');
    expect(msg).toContain('Dirección: Calle 10 #5, Los Jardines');
    expect(msg).toContain('Envío: RD$ 250');
    expect(msg).toContain('Total: RD$ 1,450');
  });

  it('retiro en tienda: lo dice y no cobra envio', () => {
    const msg = mensajeDe(buildOrderWaLink([{ product: mouse, qty: 1 }], settings, { modo: 'retiro', costo: 0 }));
    expect(msg).toContain('Retiro en tienda');
    expect(msg).not.toContain('Envío:');
    expect(msg).toContain('Total: RD$ 1,200');
  });

  it('envio gratis en una zona de precio cero', () => {
    const msg = mensajeDe(buildOrderWaLink([{ product: mouse, qty: 1 }], settings, { ...entregaDomicilio, costo: 0 }));
    expect(msg).toContain('Envío: gratis');
    expect(msg).toContain('Total: RD$ 1,200');
  });
});

describe('buildOrderWaLink con cupon', () => {
  it('nombra el descuento y lo resta del total', () => {
    const msg = mensajeDe(buildOrderWaLink([{ product: mouse, qty: 2 }], settings, undefined, { codigo: 'BIENVENIDO', descuento: 240 }));
    expect(msg).toContain('Descuento BIENVENIDO: −RD$ 240');
    expect(msg).toContain('Total: RD$ 2,160');
  });

  it('descuento y envio juntos: resta del subtotal y suma el envio', () => {
    const msg = mensajeDe(buildOrderWaLink([{ product: mouse, qty: 2 }], settings, { modo: 'domicilio', zonaNombre: 'Santiago', direccion: 'Calle 1', costo: 400 }, { codigo: 'MIL', descuento: 1000 }));
    expect(msg).toContain('Envío: RD$ 400');
    expect(msg).toContain('Descuento MIL: −RD$ 1,000');
    expect(msg).toContain('Total: RD$ 1,800');
  });

  it('sin cupon el mensaje no habla de descuentos', () => {
    const msg = mensajeDe(buildOrderWaLink([{ product: mouse, qty: 2 }], settings));
    expect(msg).not.toContain('Descuento');
  });
});

describe('EMOJI_GRUPOS', () => {
  it('no repite ningun emoji', () => {
    // Cada emoji es la clave de React de su boton. Uno repetido haria que React tratara dos
    // botones distintos como el mismo, y al pulsar uno se marcaria el otro.
    const repetidos = EMOJI_PICKS.filter((e, i) => EMOJI_PICKS.indexOf(e) !== i);
    expect(repetidos).toEqual([]);
  });

  it('todos los grupos tienen titulo y emojis', () => {
    for (const g of EMOJI_GRUPOS) {
      expect(g.titulo.trim()).not.toBe('');
      expect(g.emojis.length).toBeGreaterThan(0);
    }
  });

  it('ofrece bastante mas que la lista de solo tecnologia que habia', () => {
    expect(EMOJI_PICKS.length).toBeGreaterThan(60);
  });
});

describe('el formato con el que se guarda una imagen subida', () => {
  // Cada pixel son cuatro numeros: rojo, verde, azul y opacidad. 255 es del todo opaco.
  const pixeles = (...alfas) => new Uint8ClampedArray(alfas.flatMap((a) => [10, 20, 30, a]));

  it('una foto opaca no tiene transparencia', () => {
    expect(tieneTransparencia(pixeles(255, 255, 255))).toBe(false);
  });

  it('basta un píxel a medias para que la tenga', () => {
    expect(tieneTransparencia(pixeles(255, 255, 254))).toBe(true);
    expect(tieneTransparencia(pixeles(0, 255, 255))).toBe(true);
  });

  it('sin píxeles no inventa transparencia', () => {
    expect(tieneTransparencia(new Uint8ClampedArray([]))).toBe(false);
    expect(tieneTransparencia(null)).toBe(false);
    expect(tieneTransparencia(undefined)).toBe(false);
  });

  // Lo que de verdad importa: un logo con fondo transparente NO puede acabar en JPEG, porque
  // el JPEG rellena lo transparente con un color y le deja un recuadro detras.
  it('con transparencia guarda PNG, y sin calidad que degrade', () => {
    expect(formatoDeImagen(true)).toEqual({ mime: 'image/png', calidad: undefined });
  });

  it('sin transparencia sigue guardando JPEG comprimido, que pesa mucho menos', () => {
    expect(formatoDeImagen(false)).toEqual({ mime: 'image/jpeg', calidad: CALIDAD_JPEG });
    expect(CALIDAD_JPEG).toBeLessThan(1);
  });

  it('el servidor admite los dos formatos que puede devolver', () => {
    const admitidos = Object.keys(servidorUpload.TIPOS_PERMITIDOS);
    for (const conAlfa of [true, false]) expect(admitidos).toContain(formatoDeImagen(conAlfa).mime);
  });
});
