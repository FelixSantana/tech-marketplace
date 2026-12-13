import { describe, it, expect } from 'vitest';
import { createRequire } from 'node:module';
import {
  numeroDeFactura, limpiarFactura, cuentasDeFactura, totalDeFactura, estaPagada,
  formaDePago, facturaNueva, ESTADOS_PAGO, AVISO_SIN_NCF,
  limpiarAbonos, cobroDeFactura, nombreDeCobro, MAX_ABONOS,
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

// Una factura a medias: el cliente dio algo a cuenta y debe el resto. Lo que se guarda son los
// abonos; "abonada" no se guarda en ningún sitio, se calcula.
describe('los abonos', () => {
  const deMil = (extra) => ({ itbisPorciento: 18, lineas: [linea({ precio: 1000 })], ...extra });

  it('tira lo que no es un pago y pone fecha al que no la trae', () => {
    const abonos = limpiarAbonos([
      { monto: 500, fecha: '2026-12-01' },
      { monto: 0, fecha: '2026-12-02' },
      { monto: -40 },
      { monto: 'tres mil' },
      { monto: 250 },
    ]);
    expect(abonos.map((a) => a.monto)).toEqual([500, 250]);
    expect(abonos[1].fecha).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    // Cada uno con su id, para poder borrar el equivocado sin tocar los otros.
    expect(new Set(abonos.map((a) => a.id)).size).toBe(2);
  });

  it('respeta el id que ya tenía: borrar uno no puede mover los demás', () => {
    expect(limpiarAbonos([{ id: 'ab_1', monto: 10 }])[0].id).toBe('ab_1');
  });

  it('tiene tope', () => {
    const muchos = Array.from({ length: MAX_ABONOS + 10 }, () => ({ monto: 1 }));
    expect(limpiarAbonos(muchos)).toHaveLength(MAX_ABONOS);
  });

  it('cuenta lo entregado y lo que falta', () => {
    const c = cobroDeFactura(deMil({ abonos: [{ monto: 400 }] }));
    expect(c.total).toBe(1000);
    expect(c.abonado).toBe(400);
    expect(c.balance).toBe(600);
    expect(c.estado).toBe('parcial');
    expect(nombreDeCobro(c.estado)).toBe('Abonada');
  });

  it('sin abonos, una factura sigue siendo lo que diga su casilla', () => {
    expect(cobroDeFactura(deMil()).estado).toBe('pendiente');
    expect(cobroDeFactura(deMil({ estadoPago: 'pagada' })).estado).toBe('pagada');
    // Las facturas de antes de los abonos no tienen ninguno y no pueden cambiar de significado.
    expect(cobroDeFactura(deMil({ estadoPago: 'pagada' })).balance).toBe(0);
    expect(cobroDeFactura(deMil({ estadoPago: 'pagada' })).abonado).toBe(1000);
  });

  it('cuando los abonos llegan al total, la factura queda pagada sola', () => {
    const c = cobroDeFactura(deMil({ abonos: [{ monto: 600 }, { monto: 400 }] }));
    expect(c.estado).toBe('pagada');
    expect(c.balance).toBe(0);
    expect(estaPagada(deMil({ abonos: [{ monto: 1000 }] }))).toBe(true);
  });

  it('abonar de más no devuelve un balance negativo', () => {
    const c = cobroDeFactura(deMil({ abonos: [{ monto: 1500 }] }));
    expect(c.balance).toBe(0);
    expect(c.abonado).toBe(1500);
  });

  it('la casilla manda: marcada pagada, no queda balance aunque los abonos no lleguen', () => {
    const c = cobroDeFactura(deMil({ estadoPago: 'pagada', abonos: [{ monto: 100 }] }));
    expect(c.balance).toBe(0);
    expect(c.estado).toBe('pagada');
  });

  it('cuenta en céntimos, no en comas flotantes', () => {
    const c = cobroDeFactura({ itbisPorciento: 0, lineas: [linea({ precio: 100 })], abonos: [{ monto: 33.33 }, { monto: 33.33 }, { monto: 33.34 }] });
    expect(c.abonado).toBe(100);
    expect(c.balance).toBe(0);
  });

  it('los abonos sobreviven a limpiarFactura', () => {
    const f = limpiarFactura({ lineas: [linea()], abonos: [{ monto: 300, metodo: 'Transferencia', referencia: 'OP-8812' }] });
    expect(f.abonos).toHaveLength(1);
    expect(f.abonos[0]).toMatchObject({ monto: 300, metodo: 'Transferencia', referencia: 'OP-8812' });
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

  it('coinciden en el cobro: lo abonado, el balance y el nombre', () => {
    const casos = [
      { itbisPorciento: 18, lineas: [linea({ precio: 1000 })], abonos: [{ monto: 400 }] },
      { itbisPorciento: 18, lineas: [linea({ precio: 1000 })], abonos: [{ monto: 400 }, { monto: 600 }] },
      { itbisPorciento: 0, lineas: [linea({ precio: 500 })], estadoPago: 'pagada', abonos: [{ monto: 100 }] },
      { itbisPorciento: 18, envio: 350, lineas: [linea({ precio: 1000 })], abonos: [{ monto: 1350 }] },
      { itbisPorciento: 18, lineas: [linea({ precio: 1000 })] },
    ];
    for (const c of casos) {
      const aqui = cobroDeFactura(c);
      const alla = servidor.cobroDeFactura(c);
      expect(alla.abonado).toBe(aqui.abonado);
      expect(alla.balance).toBe(aqui.balance);
      expect(alla.estado).toBe(aqui.estado);
    }
  });

  it('el servidor limpia los abonos igual que el navegador', () => {
    const crudos = [{ monto: 500, fecha: '2026-12-01', metodo: 'Efectivo' }, { monto: 0 }, { monto: 250, id: 'ab_x' }];
    const aqui = limpiarAbonos(crudos);
    const alla = servidor.limpiarAbonos(crudos);
    expect(alla.map((a) => [a.monto, a.fecha, a.metodo, a.referencia]))
      .toEqual(aqui.map((a) => [a.monto, a.fecha, a.metodo, a.referencia]));
    expect(alla[1].id).toBe('ab_x');
    expect(servidor.MAX_ABONOS).toBe(MAX_ABONOS);
  });

  it('el correlativo corre del mayor que exista', () => {
    expect(servidor.siguienteNumero([])).toBe(1);
    expect(servidor.siguienteNumero([{ numero: 7 }, { numero: 3 }])).toBe(8);
    expect(servidor.siguienteNumero([{ numero: 'cinco' }, null, { numero: 4 }])).toBe(5);
  });
});

// Facturar un pedido de WhatsApp: el cliente nunca escribe la garantía, pero el producto la
// tiene escrita en el catálogo. Sin esto, la factura de una venta de la tienda saldría sin
// garantía y no habría forma de saber hasta cuándo se responde por el aparato.
describe('la garantía al facturar un pedido', () => {
  const require = createRequire(import.meta.url);
  const servidor = require('../../api/_lib/facturas.cjs');

  const ORDEN = {
    customerName: 'Juan Pérez',
    phone: '8095551234',
    products: [
      { productId: 'p1', name: 'Laptop HP', quantity: 1, unitPrice: 25000 },
      { productId: 'p2', name: 'Cable HDMI', quantity: 2, unitPrice: 450 },
      { name: 'Instalación', quantity: 1, unitPrice: 1500 },
    ],
  };
  const CATALOGO = [{ id: 'p1', warranty: '1 año' }, { id: 'p2', warranty: '' }];

  it('la copia del catálogo por el productId del renglón', () => {
    const f = servidor.desdeOrden(ORDEN, {}, CATALOGO);
    expect(f.lineas.map((l) => l.garantia)).toEqual(['1 año', undefined, undefined]);
  });

  it('no inventa garantía para lo que no está en el catálogo ni para un producto sin ella', () => {
    const f = servidor.desdeOrden(ORDEN, {}, [{ id: 'p9', warranty: '2 años' }]);
    expect(f.lineas.every((l) => l.garantia === undefined)).toBe(true);
  });

  it('sigue funcionando sin catálogo, que es como la llamaba antes', () => {
    const f = servidor.desdeOrden(ORDEN, {});
    expect(f.lineas).toHaveLength(3);
    expect(f.lineas[0].garantia).toBeUndefined();
  });

  it('el número de serie no se adivina: se escribe a mano después', () => {
    const f = servidor.desdeOrden(ORDEN, {}, CATALOGO);
    expect(f.lineas.every((l) => l.serie === undefined)).toBe(true);
  });

  it('de una cotización pasan tal cual la garantía, la serie y el RNC', () => {
    const f = servidor.desdeCotizacion({
      cliente: 'Ferretería', clienteRnc: '131123456', clienteId: 'c_1',
      lineas: [{ descripcion: 'Laptop', cantidad: 1, precio: 100, garantia: '6 meses', serie: 'SN-1' }],
    });
    expect(f.clienteRnc).toBe('131123456');
    expect(f.clienteId).toBe('c_1');
    expect(f.lineas[0]).toMatchObject({ garantia: '6 meses', serie: 'SN-1' });
  });
});
