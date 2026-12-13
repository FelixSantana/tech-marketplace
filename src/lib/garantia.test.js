import { describe, it, expect } from 'vitest';
import { leerGarantia, vencimientoDeGarantia, estadoDeGarantia, describirRestante, diasEntre, garantiasDeFacturas } from './garantia';

describe('leerGarantia', () => {
  it('entiende lo que el dueño escribe de verdad', () => {
    expect(leerGarantia('6 meses')).toMatchObject({ hay: true, cantidad: 6, unidad: 'meses' });
    expect(leerGarantia('1 año')).toMatchObject({ hay: true, cantidad: 1, unidad: 'anos' });
    expect(leerGarantia('1 ano')).toMatchObject({ hay: true, cantidad: 1, unidad: 'anos' });
    expect(leerGarantia('90 días')).toMatchObject({ hay: true, cantidad: 90, unidad: 'dias' });
    expect(leerGarantia('  3 AÑOS ')).toMatchObject({ hay: true, cantidad: 3, unidad: 'anos' });
    expect(leerGarantia('Garantía de un año')).toMatchObject({ hay: true, cantidad: 1, unidad: 'anos' });
    expect(leerGarantia('12 months')).toMatchObject({ hay: true, cantidad: 12, unidad: 'meses' });
  });

  it('con año y meses escritos juntos manda el año', () => {
    expect(leerGarantia('1 año (12 meses)')).toMatchObject({ cantidad: 1, unidad: 'anos' });
  });

  it('distingue no tener garantía de no entender el texto', () => {
    expect(leerGarantia('Sin garantía')).toEqual({ entendido: true, hay: false, motivo: 'sin' });
    expect(leerGarantia('')).toEqual({ entendido: true, hay: false, motivo: 'vacio' });
    expect(leerGarantia(null)).toEqual({ entendido: true, hay: false, motivo: 'vacio' });
    expect(leerGarantia('No aplica')).toEqual({ entendido: true, hay: false, motivo: 'sin' });
    expect(leerGarantia('la del fabricante')).toEqual({ entendido: false, hay: false, motivo: 'no-entendido' });
    expect(leerGarantia('6 mesed')).toEqual({ entendido: false, hay: false, motivo: 'no-entendido' });
  });

  it('reconoce la de por vida', () => {
    expect(leerGarantia('De por vida')).toMatchObject({ hay: true, perpetua: true });
    expect(leerGarantia('Garantía vitalicia')).toMatchObject({ hay: true, perpetua: true });
  });
});

describe('vencimientoDeGarantia', () => {
  it('cuenta desde la fecha de la factura', () => {
    expect(vencimientoDeGarantia('2026-06-13', '6 meses')).toBe('2026-12-13');
    expect(vencimientoDeGarantia('2026-06-13', '1 año')).toBe('2027-06-13');
    expect(vencimientoDeGarantia('2026-12-13', '90 días')).toBe('2027-03-13');
  });

  it('cambia de año sin descuadrarse', () => {
    expect(vencimientoDeGarantia('2026-11-20', '3 meses')).toBe('2027-02-20');
    expect(vencimientoDeGarantia('2026-12-31', '1 mes')).toBe('2027-01-31');
  });

  // El 31 de enero más un mes no es el 3 de marzo: una garantía no puede durar más de lo que
  // dice porque el mes siguiente sea más corto.
  it('recorta al último día cuando el día no existe en el mes de destino', () => {
    expect(vencimientoDeGarantia('2026-01-31', '1 mes')).toBe('2026-02-28');
    expect(vencimientoDeGarantia('2028-01-31', '1 mes')).toBe('2028-02-29');
    expect(vencimientoDeGarantia('2026-08-31', '1 mes')).toBe('2026-09-30');
  });

  it('no inventa fechas con lo que no se entiende', () => {
    expect(vencimientoDeGarantia('2026-06-13', 'Sin garantía')).toBe('');
    expect(vencimientoDeGarantia('2026-06-13', 'De por vida')).toBe('');
    expect(vencimientoDeGarantia('', '6 meses')).toBe('');
    expect(vencimientoDeGarantia('13/06/2026', '6 meses')).toBe('');
  });
});

describe('diasEntre', () => {
  it('cuenta los días sin que el huso horario se los coma', () => {
    expect(diasEntre('2026-12-13', '2026-12-14')).toBe(1);
    expect(diasEntre('2026-12-13', '2026-12-13')).toBe(0);
    expect(diasEntre('2026-12-14', '2026-12-13')).toBe(-1);
    // Con cambio de hora de por medio, que es donde fallan las cuentas con fechas locales.
    expect(diasEntre('2026-03-01', '2026-04-01')).toBe(31);
    expect(diasEntre('2027-12-31', '2028-12-31')).toBe(366);
  });
});

describe('estadoDeGarantia', () => {
  const hoy = '2026-12-13';

  it('dice lo que le queda', () => {
    expect(estadoDeGarantia('2026-10-01', '1 año', hoy)).toMatchObject({ estado: 'vigente', vence: '2027-10-01' });
    expect(estadoDeGarantia('2026-06-13', '6 meses', hoy)).toMatchObject({ estado: 'por-vencer', vence: '2026-12-13', dias: 0 });
    expect(estadoDeGarantia('2025-06-13', '6 meses', hoy)).toMatchObject({ estado: 'vencida' });
  });

  it('el día del vencimiento todavía cubre', () => {
    expect(estadoDeGarantia('2026-06-13', '6 meses', '2026-12-13').estado).toBe('por-vencer');
    expect(estadoDeGarantia('2026-06-13', '6 meses', '2026-12-14').estado).toBe('vencida');
  });

  it('avisa un mes antes', () => {
    expect(estadoDeGarantia('2026-01-12', '1 año', hoy)).toMatchObject({ estado: 'por-vencer', vence: '2027-01-12' });
    expect(estadoDeGarantia('2026-01-20', '1 año', hoy)).toMatchObject({ estado: 'vigente', vence: '2027-01-20' });
  });

  it('pasa los casos que no son una cuenta', () => {
    expect(estadoDeGarantia('2026-06-13', 'De por vida', hoy)).toMatchObject({ estado: 'perpetua' });
    expect(estadoDeGarantia('2026-06-13', 'Sin garantía', hoy)).toMatchObject({ estado: 'sin' });
    expect(estadoDeGarantia('2026-06-13', '', hoy)).toMatchObject({ estado: 'sin' });
    expect(estadoDeGarantia('2026-06-13', 'la del fabricante', hoy)).toMatchObject({ estado: 'desconocida', texto: 'la del fabricante' });
  });

  it('guarda el texto tal como se escribió, con tildes y mayúsculas', () => {
    expect(estadoDeGarantia('2026-06-13', ' 1 Año ', hoy).texto).toBe('1 Año');
  });
});

describe('describirRestante', () => {
  it('habla en días cuando quedan pocos y en meses cuando quedan muchos', () => {
    expect(describirRestante(1)).toBe('le queda 1 día');
    expect(describirRestante(0)).toBe('vence hoy');
    expect(describirRestante(12)).toBe('le quedan 12 días');
    expect(describirRestante(158)).toBe('le quedan unos 5 meses');
    expect(describirRestante(-1)).toBe('venció hace 1 día');
    expect(describirRestante(-200)).toBe('venció hace 7 meses');
    expect(describirRestante(null)).toBe('');
  });
});

describe('garantiasDeFacturas', () => {
  const facturas = [
    {
      id: 'f1', numero: 5, fecha: '2026-06-13', cliente: 'Félix', clienteId: 'c1',
      lineas: [
        { descripcion: 'Laptop HP', cantidad: 1, garantia: '1 año', serie: 'SN-001' },
        { descripcion: 'Cable HDMI', cantidad: 2, garantia: '' },
        { descripcion: 'Monitor', cantidad: 1, garantia: '6 meses' },
      ],
    },
    { id: 'f2', numero: 6, fecha: '2024-01-10', cliente: 'Otro', lineas: [{ descripcion: 'Impresora', cantidad: 1, garantia: '6 meses' }] },
  ];

  it('saca una fila por renglón con garantía y deja fuera los que no tienen', () => {
    const filas = garantiasDeFacturas(facturas, '2026-12-13');
    expect(filas.map((f) => f.descripcion)).toEqual(['Monitor', 'Laptop HP', 'Impresora']);
    expect(filas.find((f) => f.descripcion === 'Laptop HP')).toMatchObject({ serie: 'SN-001', cliente: 'Félix', clienteId: 'c1', vence: '2027-06-13', estado: 'vigente' });
  });

  it('pone arriba lo que está por vencerse y abajo lo vencido', () => {
    const filas = garantiasDeFacturas(facturas, '2026-12-13');
    expect(filas.map((f) => f.estado)).toEqual(['por-vencer', 'vigente', 'vencida']);
  });

  it('cada fila tiene una clave distinta aunque se repita el producto', () => {
    const filas = garantiasDeFacturas(facturas, '2026-12-13');
    expect(new Set(filas.map((f) => f.clave)).size).toBe(filas.length);
  });

  it('no se cae con una lista vacía ni con basura', () => {
    expect(garantiasDeFacturas([], '2026-12-13')).toEqual([]);
    expect(garantiasDeFacturas(null, '2026-12-13')).toEqual([]);
    expect(garantiasDeFacturas([{ id: 'x' }], '2026-12-13')).toEqual([]);
  });
});
