import { describe, it, expect } from 'vitest';
import { createRequire } from 'node:module';
import { zipDePrueba, libroDePrueba, filaDePrueba, CADENAS, FILAS_NORMALES } from './xlsx-falso.js';

const require = createRequire(import.meta.url);
const {
  tasaDeXlsx, celdasDeFila, cadenasCompartidas, fechaDeFila, tasaValida,
  hayQueRefrescar, diasDeAntiguedad, describirTasa, aPesos, FRESCA_MS, MIN_TASA, MAX_TASA,
} = require('./tasa.cjs');
const { indiceDeZip, leerDeZip } = require('./zip.cjs');

// El .xlsx de las pruebas se arma en api/_lib/xlsx-falso.js, compartido con la suite del
// manejador. Si un día el Banco Central cambia la forma del archivo, estas pruebas seguirán
// pasando y lo que fallará es bajarlo de verdad: por eso hay además una comprobación contra el
// archivo real en api/_handlers/tasa-handler.test.js.

const fila = filaDePrueba;
const libro = libroDePrueba;

const NORMAL = FILAS_NORMALES;

describe('leer la tasa del Excel del Banco Central', () => {
  it('saca la última fila: fecha, compra y venta', () => {
    expect(tasaDeXlsx(libro(NORMAL))).toEqual({ fecha: '2026-12-11', compra: 61.9267, venta: 62.2909, fuente: 'BCRD' });
  });

  // Al final de la tabla suele haber filas vacías o una nota a pie. La buena es la última que
  // tiene sentido, no la última que existe.
  it('se salta las filas de relleno del final', () => {
    const conBasura = [...NORMAL, '<row/>', '<row><c t="s"><v>0</v></c></row>', '<row><c/><c/><c/><c/><c/></row>'];
    expect(tasaDeXlsx(libro(conBasura)).fecha).toBe('2026-12-11');
  });

  it('recorta la cola del punto flotante, como las publica el Banco Central', () => {
    const t = tasaDeXlsx(libro([fila(2026, 'Dic', 11, 61.926699999999997, 62.290900000000001)]));
    expect(t.venta).toBe(62.2909);
    expect(t.compra).toBe(61.9267);
  });

  it('busca la hoja por su nombre, no por su posición', () => {
    expect(tasaDeXlsx(libro(NORMAL, { destino: '/xl/worksheets/sheet1.xml' })).fecha).toBe('2026-12-11');
  });

  it('un libro sin hoja Diaria no se adivina', () => {
    expect(() => tasaDeXlsx(libro(NORMAL, { hoja: 'Otra' }))).toThrow('SIN_HOJA_DIARIA');
  });

  it('un libro sin ninguna fila con sentido tampoco', () => {
    expect(() => tasaDeXlsx(libro(['<row/>']))).toThrow('SIN_TASA');
  });

  // El archivo viene de fuera: lo que no se entiende se rechaza, no se interpreta a medias.
  it('aguanta un archivo que no es un ZIP', () => {
    for (const b of [Buffer.from('no soy un zip'), Buffer.alloc(0), Buffer.alloc(40)]) {
      expect(() => tasaDeXlsx(b)).toThrow();
    }
  });

  // La defensa que importa: una cifra fuera de rango significa que el archivo cambió de forma
  // —otra columna, otra escala— y eso multiplicaría los precios de la tienda.
  it('no se cree una cifra imposible', () => {
    for (const mala of [0, 1.5, 6229, 999999, -62]) {
      expect(() => tasaDeXlsx(libro([fila(2026, 'Dic', 11, mala, mala)])), String(mala)).toThrow('SIN_TASA');
    }
  });

  it('si la última fila está rota, usa la anterior buena', () => {
    const rota = [...NORMAL, fila(2026, 'Dic', 12, 'x', 'y')];
    expect(tasaDeXlsx(libro(rota)).fecha).toBe('2026-12-11');
  });

  it('lee también un ZIP guardado sin comprimir', () => {
    const plano = zipDePrueba([
      ['xl/workbook.xml', '<workbook><sheets><sheet name="Diaria" r:id="rId1"/></sheets></workbook>'],
      ['xl/_rels/workbook.xml.rels', '<Relationships><Relationship Id="rId1" Target="worksheets/sheet1.xml"/></Relationships>'],
      ['xl/worksheets/sheet1.xml', `<worksheet><sheetData>${fila(2026, 'Dic', 11, 61.9267, 62.2909).replace(/t="s"><v>16/, '><v>Dic')}</sheetData></worksheet>`],
    ], { metodo: 0 });
    expect(tasaDeXlsx(plano).venta).toBe(62.2909);
  });
});

describe('las piezas sueltas', () => {
  it('celdasDeFila resuelve los textos compartidos y las celdas vacías', () => {
    expect(celdasDeFila('<c><v>2026</v></c><c t="s"><v>16</v></c><c/><c t="inlineStr"><is><t>hola</t></is></c>', CADENAS))
      .toEqual(['2026', 'Dic', '', 'hola']);
  });

  it('cadenasCompartidas pega un texto partido en varios trozos', () => {
    expect(cadenasCompartidas('<sst><si><r><t>Di</t></r><r><t>c</t></r></si><si><t>Ene</t></si></sst>')).toEqual(['Dic', 'Ene']);
  });

  it('fechaDeFila arma el ISO y rechaza lo imposible', () => {
    expect(fechaDeFila(2026, 'Dic', 1)).toBe('2026-12-01');
    expect(fechaDeFila('1991', 'Ene', '2')).toBe('1991-01-02');
    for (const mala of [[2026, 'Dic', 32], [2026, 'Xyz', 1], [1800, 'Ene', 1], [2026, 'Dic', 0], ['', '', '']]) {
      expect(fechaDeFila(...mala), JSON.stringify(mala)).toBe('');
    }
  });

  it('tasaValida pone la frontera donde dice', () => {
    expect(tasaValida(MIN_TASA)).toBe(true);
    expect(tasaValida(MAX_TASA)).toBe(true);
    expect(tasaValida(MIN_TASA - 0.01)).toBe(false);
    expect(tasaValida(MAX_TASA + 0.01)).toBe(false);
    for (const v of [NaN, Infinity, null, undefined, 'x']) expect(tasaValida(v)).toBe(false);
  });
});

describe('cuándo se vuelve a preguntar', () => {
  const AHORA = Date.parse('2026-12-13T15:00:00Z');
  const buena = { venta: 62.29, compra: 61.92, fecha: '2026-12-11', consultada: AHORA - 1000 };

  it('con nada guardado, sí', () => {
    for (const g of [null, undefined, {}, { venta: 'x', fecha: '2026-12-11' }, { venta: 62.29 }]) {
      expect(hayQueRefrescar(g, AHORA), JSON.stringify(g)).toBe(true);
    }
  });

  it('recién consultada, no', () => {
    expect(hayQueRefrescar(buena, AHORA)).toBe(false);
    expect(hayQueRefrescar({ ...buena, consultada: AHORA - FRESCA_MS + 1000 }, AHORA)).toBe(false);
  });

  it('pasadas las seis horas, sí', () => {
    expect(hayQueRefrescar({ ...buena, consultada: AHORA - FRESCA_MS }, AHORA)).toBe(true);
  });

  // Que la tasa sea del viernes no es motivo para bajar el archivo otra vez un domingo: no va a
  // haber una más nueva hasta el lunes.
  it('una tasa de hace días recién consultada no se vuelve a pedir', () => {
    expect(hayQueRefrescar({ ...buena, fecha: '2026-12-04', consultada: AHORA - 60000 }, AHORA)).toBe(false);
  });

  it('un reloj que marca el futuro no congela la tasa para siempre', () => {
    expect(hayQueRefrescar({ ...buena, consultada: AHORA + 86400000 }, AHORA)).toBe(true);
  });
});

describe('lo que ve quien mira el panel', () => {
  const g = { venta: 62.2909, compra: 61.9267, fecha: '2026-12-11', fuente: 'BCRD' };

  it('describe la tasa con su fecha y su antigüedad', () => {
    expect(describirTasa(g, '2026-12-13')).toEqual({ venta: 62.2909, compra: 61.9267, fecha: '2026-12-11', fuente: 'BCRD', dias: 2, vieja: false });
  });

  it('marca como vieja la que pasa de cinco días', () => {
    expect(describirTasa(g, '2026-12-17').vieja).toBe(true);
    expect(describirTasa(g, '2026-12-16').vieja).toBe(false);
  });

  it('sin tasa devuelve null, para que nadie rellene un cero', () => {
    for (const v of [null, undefined, {}, { venta: 0 }, { venta: 'x' }]) expect(describirTasa(v, '2026-12-13')).toBeNull();
  });

  it('diasDeAntiguedad cruza el cambio de mes y aguanta una fecha rota', () => {
    expect(diasDeAntiguedad('2026-11-28', '2026-12-02')).toBe(4);
    expect(diasDeAntiguedad('2026-12-11', '2026-12-11')).toBe(0);
    expect(diasDeAntiguedad('ayer', '2026-12-11')).toBeNull();
  });
});

describe('convertir a pesos', () => {
  it('multiplica por la venta y redondea a céntimos', () => {
    expect(aPesos(85, { venta: 62.2909 })).toBe(5294.73);
    expect(aPesos(389.99, { venta: 62.2909 })).toBe(24292.83);
  });

  it('sin tasa buena no inventa un número', () => {
    for (const t of [null, {}, { venta: 0 }, { venta: 'x' }, { venta: 9999 }]) expect(aPesos(85, t), JSON.stringify(t)).toBe(0);
    for (const m of [0, -5, 'x', null]) expect(aPesos(m, { venta: 62.2909 }), String(m)).toBe(0);
  });
});

describe('el lector de ZIP', () => {
  const z = libro(NORMAL);

  it('encuentra los miembros por su nombre', () => {
    const i = indiceDeZip(z);
    expect([...i.keys()]).toContain('xl/workbook.xml');
    expect(leerDeZip(z, i, 'xl/workbook.xml').toString('utf8')).toContain('Diaria');
  });

  it('un miembro que no está se dice, no se devuelve vacío', () => {
    expect(() => leerDeZip(z, indiceDeZip(z), 'xl/noexiste.xml')).toThrow('ZIP_SIN_MIEMBRO');
  });

  it('lo que no es un ZIP se rechaza', () => {
    for (const b of [Buffer.from('hola'), Buffer.alloc(0), Buffer.alloc(30), 'no soy un buffer', null]) {
      expect(() => indiceDeZip(b)).toThrow();
    }
  });
});
