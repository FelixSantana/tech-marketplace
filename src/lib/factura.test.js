import { describe, it, expect } from 'vitest';
import { createRequire } from 'node:module';
import {
  numeroDeFactura, limpiarFactura, cuentasDeFactura, totalDeFactura, estaPagada,
  formaDePago, facturaNueva, ESTADOS_PAGO, AVISO_SIN_NCF,
} from './factura';

const linea = (extra) => ({ descripcion: 'Teclado', cantidad: 1, precio: 1200, itbis: true, ...extra });

describe('el número de factura', () => {
  it('es un correlativo con prefijo', () => {
    expect(numeroDeFactura({ numero: 1 })).toBe('FAC-0001');
    expect(numeroDeFactura({ numero: 42 })).toBe('FAC-0042');
    expect(numeroDeFactura({ numero: 12345 })).toBe('FAC-12345');
  });

  it('aguanta basura sin inventarse un número raro', () => {
    expect(numeroDeFactura({})).toBe('FAC-0001');
    expect(numeroDeFactura(null)).toBe('FAC-0001');
    expect(numeroDeFactura({ numero: 'siete' })).toBe('FAC-0001');
  });
});

describe('las cuentas de una factura', () => {
  it('saca el ITBIS de dentro, igual que una cotización', () => {
    const c = cuentasDeFactura({ itbisPorciento: 18, lineas: [linea({ precio: 5500 })] });
    expect(c.subtotal).toBe(4661.02);
    expect(c.itbis).toBe(838.98);
    expect(c.total).toBe(5500);
  });

  it('resta el descuento DESPUÉS del impuesto y suma el envío', () => {
    // Así es como lo calculó la orden. Cambiar el orden aquí haría que la factura y el pedido
    // dijeran cifras distintas por lo mismo.
    const c = cuentasDeFactura({ itbisPorciento: 18, descuento: 400, envio: 250, lineas: [linea({ precio: 1200, cantidad: 2 })] });
    expect(c.subtotal + c.itbis).toBe(2400);
    expect(c.total).toBe(2250);
  });

  it('un descuento mayor que la venta no deja el total en negativo', () => {
    const c = cuentasDeFactura({ itbisPorciento: 0, descuento: 99999, envio: 100, lineas: [linea({ precio: 1000 })] });
    expect(c.total).toBe(100);
  });

  it('sin descuento ni envío, el total son los renglones', () => {
    expect(totalDeFactura({ itbisPorciento: 18, lineas: [linea({ precio: 1200, cantidad: 3 })] })).toBe(3600);
  });
});

describe('el estado de pago', () => {
  it('nace pendiente y solo acepta lo que existe', () => {
    expect(limpiarFactura({}).estadoPago).toBe('pendiente');
    expect(limpiarFactura({ estadoPago: 'a medias' }).estadoPago).toBe('pendiente');
    expect(limpiarFactura({ estadoPago: 'pagada' }).estadoPago).toBe('pagada');
    expect(estaPagada({ estadoPago: 'pagada' })).toBe(true);
  });

  it('la forma de pago se calla cuando no se sabe', () => {
    // "Forma de pago: —" no informa de nada y le quita sitio a lo que sí.
    expect(formaDePago({})).toBe('');
    expect(formaDePago({ metodoPago: 'Efectivo' })).toBe('Efectivo');
    expect(formaDePago({ metodoPago: 'Transferencia', referenciaPago: '8845' })).toBe('Transferencia · Ref. 8845');
  });

  it('los estados que se ofrecen tienen nombre', () => {
    for (const e of ESTADOS_PAGO) {
      expect(e.valor).toMatch(/^[a-z]+$/);
      expect(e.nombre.trim()).not.toBe('');
    }
  });
});

describe('sin valor fiscal', () => {
  it('el aviso dice lo que es, sin medias tintas', () => {
    // Un papel que PAREZCA fiscal sin serlo es peor que uno que diga claramente lo que es: el
    // cliente lo lleva a su contable, no le sirve, y el problema vuelve.
    expect(AVISO_SIN_NCF).toMatch(/sin valor fiscal/i);
    expect(AVISO_SIN_NCF).toMatch(/cr[ée]dito fiscal/i);
  });
});

describe('una factura nueva', () => {
  it('toma los datos que la tienda ya tiene puestos', () => {
    const f = facturaNueva({ cotizacion: { vendedor: 'Felix', condicionPago: '100% contra entrega', itbisPorciento: 18 } });
    expect(f).toMatchObject({ vendedor: 'Felix', condicionPago: '100% contra entrega', itbisPorciento: 18, estadoPago: 'pendiente' });
  });
});

describe('la versión del servidor dice lo mismo', () => {
  const require = createRequire(import.meta.url);
  const servidor = require('../../api/_lib/facturas.cjs');

  it('coinciden en el número', () => {
    for (const n of [1, 42, 12345]) expect(servidor.numeroVisible(n)).toBe(numeroDeFactura({ numero: n }));
  });

  it('coinciden en las cuentas, con descuento y envío', () => {
    const casos = [
      { itbisPorciento: 18, lineas: [linea({ precio: 5500 })] },
      { itbisPorciento: 18, descuento: 400, envio: 250, lineas: [linea({ precio: 1200, cantidad: 2 })] },
      { itbisPorciento: 0, lineas: [linea({ precio: 1000, itbis: false })] },
      { itbisPorciento: 18, descuento: 99999, envio: 100, lineas: [linea({ precio: 1000 })] },
    ];
    for (const c of casos) {
      const aqui = cuentasDeFactura(c);
      const alla = servidor.cuentasDeFactura(c);
      expect(alla.subtotal).toBe(aqui.subtotal);
      expect(alla.itbis).toBe(aqui.itbis);
      expect(alla.total).toBe(aqui.total);
    }
  });

  it('el servidor tampoco deja escribir el número ni el origen desde el cuerpo', () => {
    // Un número de factura repetido es un problema de contabilidad que no se arregla después.
    const guardada = servidor.actualizarFactura(
      { id: 'fac_1', numero: 9, ordenId: 'ord_1', createdAt: '2026-01-01T00:00:00.000Z' },
      { id: 'otro', numero: 1, ordenId: 'ord_falsa', cliente: 'A', lineas: [linea()] },
    );
    expect(guardada.id).toBe('fac_1');
    expect(guardada.numero).toBe(9);
    expect(guardada.ordenId).toBe('ord_1');
    expect(guardada.createdAt).toBe('2026-01-01T00:00:00.000Z');
  });

  it('el correlativo corre del mayor que exista', () => {
    expect(servidor.siguienteNumero([])).toBe(1);
    expect(servidor.siguienteNumero([{ numero: 7 }, { numero: 3 }])).toBe(8);
    expect(servidor.siguienteNumero([{ numero: 'cinco' }, null, { numero: 4 }])).toBe(5);
  });
});
