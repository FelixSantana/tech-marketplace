// El PDF, leído por dentro.
//
// jsPDF no devuelve texto: devuelve un archivo. Pero el archivo lleva sus textos en flujos
// comprimidos con deflate, y eso sí se puede abrir aquí sin navegador ni programa extra. Es la
// única forma de probar que un dato llega al papel; mirar el PDF con los ojos no deja guardia.
//
// Solo se prueba lo que un error rompería de verdad: que el dato del cliente salga, que no salga
// cuando está vacío, y que una cifra no se cuele donde no toca.

import { describe, it, expect } from 'vitest';
import zlib from 'node:zlib';
import { pdfDeFactura } from './facturaPdf';

const SETTINGS = { storeName: 'Prueba', moneda: 'DOP' };
const FACTURA = {
  numero: 7,
  cliente: 'Juan Pérez',
  clienteDireccion: 'Calle Primera 10, Santiago',
  clienteTelefono: '8095551234',
  fecha: '2026-12-09',
  condicionPago: 'Contado',
  lineas: [{ descripcion: 'Monitor', cantidad: 1, precio: 7950, itbis: true }],
};

// Los textos van entre paréntesis en el flujo del PDF: (Juan Pérez) Tj. Así que se devuelve el
// flujo entero y las pruebas buscan "(dato)", que es más estricto que buscar el dato suelto.
async function textoDelPdf(factura, settings = SETTINGS) {
  const { blob } = await pdfDeFactura(factura, settings);
  const buf = Buffer.from(await blob.arrayBuffer());
  let salida = '';
  let i = 0;
  for (;;) {
    const abre = buf.indexOf('stream', i);
    if (abre < 0) break;
    let desde = abre + 'stream'.length;
    while (buf[desde] === 0x0d || buf[desde] === 0x0a) desde++;
    const cierra = buf.indexOf('endstream', desde);
    if (cierra < 0) break;
    const crudo = buf.subarray(desde, cierra);
    // Los flujos de fuentes no están comprimidos y no interesan; si no infla, se añade crudo.
    try { salida += zlib.inflateSync(crudo).toString('latin1'); }
    catch { salida += crudo.toString('latin1'); }
    i = cierra + 'endstream'.length;
  }
  return salida;
}

describe('el bloque del cliente', () => {
  it('imprime el RNC cuando el cliente lo tiene', async () => {
    const t = await textoDelPdf({ ...FACTURA, clienteRnc: '131234567' });
    expect(t).toContain('(RNC 131234567)');
    expect(t).toContain('(Juan Pérez)');
  });

  it('no deja una línea de RNC vacía cuando el cliente no lo dio', async () => {
    const t = await textoDelPdf(FACTURA);
    expect(t).not.toContain('(RNC )');
    expect(t).not.toContain('(RNC)');
    // Y lo demás sigue en su sitio: la línea que falta no corre las otras.
    expect(t).toContain('(Calle Primera 10, Santiago)');
  });

  it('pone el RNC antes de la dirección, que es donde lo busca una contabilidad', async () => {
    const t = await textoDelPdf({ ...FACTURA, clienteRnc: '131234567' });
    // Los dos tienen que estar: un indexOf de -1 también sería "antes" y la prueba pasaría sola.
    expect(t.indexOf('(RNC 131234567)')).toBeGreaterThan(-1);
    expect(t.indexOf('(Calle Primera 10')).toBeGreaterThan(-1);
    expect(t.indexOf('(RNC 131234567)')).toBeLessThan(t.indexOf('(Calle Primera 10'));
  });
});

describe('los abonos en el papel', () => {
  const conAbonos = (abonos, extra) => ({ ...FACTURA, abonos, ...extra });

  it('no asoman cuando no hay ninguno', async () => {
    const t = await textoDelPdf(FACTURA);
    expect(t).not.toContain('(BALANCE)');
    expect(t).not.toContain('(ABONO');
  });

  it('con tres o menos, cada uno con su fecha, y el balance debajo', async () => {
    const t = await textoDelPdf(conAbonos([
      { monto: 3000, fecha: '2026-12-01' },
      { monto: 1500, fecha: '2026-12-05' },
    ]));
    expect(t).toContain('(ABONO 1/12/26)');
    expect(t).toContain('(ABONO 5/12/26)');
    expect(t).toContain('(BALANCE)');
    // El total NO cambia: un abono no abarata la venta.
    expect(t).toContain('(7,950.00)');
    expect(t).toContain('(3,450.00)'); // lo que falta: 7,950 − 3,000 − 1,500
    expect(t).toContain('(ABONADA)');
  });

  it('con cuatro o más se juntan en una línea', async () => {
    const t = await textoDelPdf(conAbonos([
      { monto: 1000, fecha: '2026-12-01' }, { monto: 1000, fecha: '2026-12-02' },
      { monto: 1000, fecha: '2026-12-03' }, { monto: 1000, fecha: '2026-12-04' },
    ]));
    expect(t).toContain('(ABONADO \\(4 pagos\\))');
    expect(t).not.toContain('(ABONO 1/12/26)');
  });

  it('cuando los abonos cubren el total, el papel dice pagada', async () => {
    const t = await textoDelPdf(conAbonos([{ monto: 7950, fecha: '2026-12-01' }]));
    expect(t).toContain('(PAGADA)');
    expect(t).toContain('(0.00)');
  });
});

// La garantía dejó de ir metida dentro de `detalle` y pasó a ser un campo propio. Lo que no
// puede cambiar es el papel: si el renglón no la imprimiera, el cliente se quedaría sin la única
// prueba de hasta cuándo se le responde por el aparato.
describe('la garantía y la serie en el papel', () => {
  const conLinea = (extra) => ({ ...FACTURA, lineas: [{ ...FACTURA.lineas[0], ...extra }] });

  it('imprime la garantía del renglón', async () => {
    const t = await textoDelPdf(conLinea({ garantia: '1 año' }));
    expect(t).toContain('(Garant');
    expect(t).toContain('(Monitor)');
  });

  it('imprime la serie junto a la garantía', async () => {
    const t = await textoDelPdf(conLinea({ garantia: '6 meses', serie: 'SN-0012' }));
    expect(t).toMatch(/\(Garant[^)]*6 meses · Serie: SN-0012\)/);
  });

  it('con serie y sin garantía sale solo la serie, sin separador suelto', async () => {
    const t = await textoDelPdf(conLinea({ serie: 'SN-0012' }));
    expect(t).toContain('(Serie: SN-0012)');
    expect(t).not.toContain('( · Serie');
  });

  it('sin ninguna de las dos no deja una línea gris vacía', async () => {
    const t = await textoDelPdf(conLinea({}));
    expect(t).not.toContain('(Serie: )');
    expect(t).not.toContain('(Garantía: )');
    expect(t).toContain('(Monitor)');
  });

  it('el detalle y la garantía caben los dos en la misma línea', async () => {
    const t = await textoDelPdf(conLinea({ detalle: 'Entrega en 3 días', garantia: '1 año' }));
    expect(t).toMatch(/\(Entrega en 3 d[^)]*Garant[^)]*1 a[^)]*\)/);
  });
});
