import { describe, it, expect } from 'vitest';
import { calendario, letraDelDia, diaYMes, hoyEnRD } from './serieDias.js';

const dia = (fecha, visita, pedido = 0) => ({ fecha, visita, pedido });

describe('calendario', () => {
  it('rellena con ceros los dias que el API no manda', () => {
    const r = calendario([dia('2026-12-01', 5), dia('2026-12-04', 9)], '2026-12-04');
    expect(r.map((d) => d.fecha)).toEqual(['2026-12-01', '2026-12-02', '2026-12-03', '2026-12-04']);
    expect(r.map((d) => d.visita)).toEqual([5, 0, 0, 9]);
  });

  it('llega hasta hoy aunque no haya habido ni una visita en varios dias', () => {
    const r = calendario([dia('2026-12-01', 5)], '2026-12-05');
    expect(r).toHaveLength(5);
    expect(r[4]).toMatchObject({ fecha: '2026-12-05', visita: 0, pedido: 0 });
  });

  it('no inventa dias antes del primero con datos', () => {
    const r = calendario([dia('2026-12-08', 2)], '2026-12-09');
    expect(r.map((d) => d.fecha)).toEqual(['2026-12-08', '2026-12-09']);
  });

  it('si el ultimo dia con datos es posterior a "hoy", no recorta', () => {
    const r = calendario([dia('2026-12-08', 2), dia('2026-12-11', 4)], '2026-12-09');
    expect(r[r.length - 1].fecha).toBe('2026-12-11');
  });

  it('cruza el cambio de mes y de anno', () => {
    const r = calendario([dia('2026-12-30', 1), dia('2027-01-02', 3)], '2027-01-02');
    expect(r.map((d) => d.fecha)).toEqual(['2026-12-30', '2026-12-31', '2027-01-01', '2027-01-02']);
  });

  it('devuelve lista vacia si no hay nada utilizable', () => {
    expect(calendario([], '2026-12-09')).toEqual([]);
    expect(calendario(null, '2026-12-09')).toEqual([]);
    expect(calendario([{ fecha: 'ayer', visita: 3 }], '2026-12-09')).toEqual([]);
    expect(calendario([{ visita: 3 }], '2026-12-09')).toEqual([]);
  });

  it('sanea los numeros que vengan mal', () => {
    const r = calendario([{ fecha: '2026-12-09', visita: '7', pedido: -2 }], '2026-12-09');
    expect(r[0]).toMatchObject({ visita: 7, pedido: 0 });
  });

  it('no se queda girando con una fecha corrupta', () => {
    const r = calendario([dia('1970-01-01', 1), dia('2026-12-09', 1)], '2026-12-09');
    expect(r.length).toBeLessThanOrEqual(400);
  });

  it('cada dia trae su letra', () => {
    // 2026-12-09 es miercoles.
    expect(calendario([dia('2026-12-09', 1)], '2026-12-09')[0].letra).toBe('X');
  });
});

describe('etiquetas', () => {
  it('letraDelDia usa las iniciales de la semana en espannol', () => {
    expect(letraDelDia('2026-12-06')).toBe('D');
    expect(letraDelDia('2026-12-07')).toBe('L');
    expect(letraDelDia('2026-12-09')).toBe('X');
    expect(letraDelDia('2026-12-12')).toBe('S');
  });

  it('diaYMes quita los ceros de delante', () => {
    expect(diaYMes('2026-12-05')).toBe('5/12');
    expect(diaYMes('2026-01-31')).toBe('31/1');
  });
});

describe('hoyEnRD', () => {
  it('devuelve una fecha con forma de fecha', () => {
    expect(hoyEnRD()).toMatch(/^\d{4}-\d{2}-\d{2}$/);
  });
});
