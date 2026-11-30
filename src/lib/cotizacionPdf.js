// La cotización como documento: qué título lleva, qué filas van en su cabecera y qué totales.
//
// El dibujo no está aquí. Vive en documentoPdf.js, compartido con la factura, porque las dos
// son el mismo papel con otro título: mismo membrete, mismo bloque de cliente, misma tabla de
// seis columnas. Tenerlo dos veces significaría que un arreglo de maquetación se hace dos
// veces y se olvida una.

import { limpiarCotizacion, numeroDeCotizacion, vencimientoDe, cuentasDeCotizacion, datosDePapel } from './cotizacion';
import { pdfDeDocumento, fechaLarga } from './documentoPdf';

export { descargarArchivo, abrirEnPestana, nombreDeArchivo } from './documentoPdf';

export async function pdfDeCotizacion(cotizacionCruda, settings) {
  const cotizacion = { ...limpiarCotizacion(cotizacionCruda), numero: cotizacionCruda.numero, sufijo: cotizacionCruda.sufijo };
  const papel = datosDePapel(settings, cotizacion);
  const cuentas = cuentasDeCotizacion(cotizacion);
  const numero = numeroDeCotizacion(cotizacion);

  return pdfDeDocumento({
    titulo: 'COTIZACIÓN',
    titulo_pdf: `Cotización ${numero}`,
    asunto: `Cotización para ${cotizacion.cliente}`,
    numero,
    prefijoArchivo: 'Cotizacion',
    campos: [
      ['Cotización No:', numero],
      ['Fecha de emisión:', fechaLarga(cotizacion.fecha)],
      ['Fecha de expiración:', fechaLarga(vencimientoDe(cotizacion))],
      ['Condición de pago:', cotizacion.condicionPago],
    ],
    cliente: { nombre: cotizacion.cliente, direccion: cotizacion.clienteDireccion, telefono: cotizacion.clienteTelefono },
    cuentas,
    totales: {
      filas: [
        ['SUBTOTAL', cuentas.subtotal],
        // Con tasa se dice cuál: "ITBIS 18%" informa; "ITBIS" a secas obliga a dividir.
        [cuentas.tasa > 0 ? `ITBIS ${cuentas.tasa}%` : 'ITBIS', cuentas.itbis],
      ],
      totalEtiqueta: `TOTAL ${papel.moneda}`,
      totalValor: cuentas.total,
      pie: [cuentas.tasa > 0 && cuentas.incluido ? 'Precios con ITBIS incluido.' : ''],
    },
    nota: cotizacion.nota,
  }, papel);
}
