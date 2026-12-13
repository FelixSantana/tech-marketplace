// Un .xlsx armado a mano, para las pruebas.
//
// Se construye el ZIP en vez de guardar un binario en el repositorio: así se ve exactamente qué
// se está leyendo y se puede torcer a voluntad —una fila rota, una cifra imposible, un libro
// sin la hoja— sin tener que abrir Excel. No acaba en .test.js a propósito: lo usan dos suites
// (api/_lib/tasa.test.js y api/_handlers/tasa-handler.test.js) y vitest no debe ejecutarlo.

import { deflateRawSync } from 'node:zlib';

export function zipDePrueba(archivos, { metodo = 8 } = {}) {
  const locales = [];
  const central = [];
  let desplaz = 0;
  for (const [nombre, texto] of archivos) {
    const crudo = Buffer.from(texto, 'utf8');
    const datos = metodo === 8 ? deflateRawSync(crudo) : crudo;
    const n = Buffer.from(nombre, 'utf8');
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(metodo, 8);
    local.writeUInt32LE(datos.length, 18);
    local.writeUInt32LE(crudo.length, 22);
    local.writeUInt16LE(n.length, 26);
    locales.push(local, n, datos);

    const dir = Buffer.alloc(46);
    dir.writeUInt32LE(0x02014b50, 0);
    dir.writeUInt16LE(metodo, 10);
    dir.writeUInt32LE(datos.length, 20);
    dir.writeUInt32LE(crudo.length, 24);
    dir.writeUInt16LE(n.length, 28);
    dir.writeUInt32LE(desplaz, 42);
    central.push(dir, n);
    desplaz += local.length + n.length + datos.length;
  }
  const cuerpo = Buffer.concat(locales);
  const dirs = Buffer.concat(central);
  const fin = Buffer.alloc(22);
  fin.writeUInt32LE(0x06054b50, 0);
  fin.writeUInt16LE(archivos.length, 8);
  fin.writeUInt16LE(archivos.length, 10);
  fin.writeUInt32LE(dirs.length, 12);
  fin.writeUInt32LE(cuerpo.length, 16);
  return Buffer.concat([cuerpo, dirs, fin]);
}

// Las mismas cadenas compartidas que trae el libro del Banco Central, en el mismo orden: la
// celda del mes guarda el número de la entrada, no el texto.
export const CADENAS = ['Año', 'Mes', 'Día', 'Compra', 'Venta', 'Ene', 'Feb', 'Mar', 'Abr', 'May', 'Jun', 'Jul', 'Ago', 'Sep', 'Oct', 'Nov', 'Dic'];

export const filaDePrueba = (anio, mes, dia, compra, venta) => `<row><c><v>${anio}</v></c>`
  + `<c t="s"><v>${CADENAS.indexOf(mes)}</v></c><c><v>${dia}</v></c><c><v>${compra}</v></c><c><v>${venta}</v></c></row>`;

export function libroDePrueba(filas, { hoja = 'Diaria', destino = 'worksheets/sheet1.xml', conCadenas = true } = {}) {
  const cabecera = '<row>' + [0, 1, 2, 3, 4].map((i) => `<c t="s"><v>${i}</v></c>`).join('') + '</row>';
  const archivos = [
    ['xl/workbook.xml', `<workbook><sheets><sheet name="${hoja}" sheetId="1" r:id="rId1"/><sheet name="PromMensual" sheetId="2" r:id="rId2"/></sheets></workbook>`],
    ['xl/_rels/workbook.xml.rels', `<Relationships><Relationship Id="rId1" Target="${destino}"/><Relationship Id="rId2" Target="worksheets/sheet2.xml"/></Relationships>`],
    ['xl/worksheets/sheet1.xml', `<worksheet><sheetData>${[cabecera, ...filas].join('')}</sheetData></worksheet>`],
    ['xl/worksheets/sheet2.xml', '<worksheet><sheetData/></worksheet>'],
  ];
  if (conCadenas) archivos.push(['xl/sharedStrings.xml', `<sst>${CADENAS.map((c) => `<si><t>${c}</t></si>`).join('')}</sst>`]);
  return zipDePrueba(archivos);
}

// Tres días seguidos de diciembre de 2026, copiados del archivo real.
export const FILAS_NORMALES = [
  filaDePrueba(2026, 'Dic', 9, 61.7043, 62.149),
  filaDePrueba(2026, 'Dic', 10, 61.7688, 62.2725),
  filaDePrueba(2026, 'Dic', 11, 61.9267, 62.2909),
];
