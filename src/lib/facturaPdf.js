// La factura como documento: qué título lleva, qué filas van en su cabecera y qué totales.
//
// El dibujo vive en documentoPdf.js, compartido con la cotización. Aquí solo está lo que
// distingue a una factura: el título, el número correlativo, la forma de pago, el estado, las
// filas de descuento y envío, y el aviso de que no tiene valor fiscal.

import { limpiarFactura, numeroDeFactura, cuentasDeFactura, formaDePago, nombreDeEstadoPago, AVISO_SIN_NCF } from './factura';
import { datosDePapel } from './cotizacion';
import { pdfDeDocumento, fechaLarga } from './documentoPdf';

export { descargarArchivo, abrirEnPestana } from './documentoPdf';

export async function pdfDeFactura(facturaCruda, settings) {
  const factura = { ...limpiarFactura(facturaCruda), numero: facturaCruda.numero };
  const papel = datosDePapel(settings, factura);
  const cuentas = cuentasDeFactura(factura);
  const numero = numeroDeFactura(factura);

  // Descuento y envío solo salen si existen. Una fila "DESCUENTO 0.00" no informa de nada y
  // hace la columna más larga de lo que hace falta.
  const filas = [
    ['SUBTOTAL', cuentas.subtotal],
    [cuentas.tasa > 0 ? `ITBIS ${cuentas.tasa}%` : 'ITBIS', cuentas.itbis],
  ];
  // En negativo, porque resta: un "DESCUENTO 1,000.00" entre dos cifras que suman se lee mal.
  if (cuentas.descuento > 0) filas.push(['DESCUENTO', -cuentas.descuento]);
  if (cuentas.envio > 0) filas.push(['ENVÍO', cuentas.envio]);

  return pdfDeDocumento({
    titulo: 'FACTURA DE VENTA',
    titulo_pdf: `Factura ${numero}`,
    asunto: `Factura para ${factura.cliente}`,
    numero,
    prefijoArchivo: 'Factura',
    campos: [
      ['Factura No:', numero],
      ['Fecha de emisión:', fechaLarga(factura.fecha)],
      ['Condición de pago:', factura.condicionPago],
      ['Forma de pago:', formaDePago(factura)],
      ['Estado:', nombreDeEstadoPago(factura.estadoPago).toUpperCase()],
    ],
    cliente: { nombre: factura.cliente, rnc: factura.clienteRnc, direccion: factura.clienteDireccion, telefono: factura.clienteTelefono },
    cuentas,
    totales: {
      filas,
      totalEtiqueta: `TOTAL ${papel.moneda}`,
      totalValor: cuentas.total,
      // El aviso de que no es fiscal va SIEMPRE, pegado al total, que es donde se mira. Un
      // papel que parezca fiscal sin serlo es peor que uno que diga claramente lo que es.
      pie: [cuentas.tasa > 0 && cuentas.incluido ? 'Precios con ITBIS incluido.' : '', AVISO_SIN_NCF],
    },
    nota: factura.nota,
  }, papel);
}
