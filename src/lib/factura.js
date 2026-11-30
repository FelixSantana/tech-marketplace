// Facturas: el papel que se entrega cuando la venta ya ocurrió.
//
// SIN VALOR FISCAL, y dicho en el propio documento. En la República Dominicana una factura con
// valor fiscal lleva un NCF que autoriza la DGII, con su tipo y su secuencia. Esta tienda
// todavía no los tiene, y un papel que PAREZCA fiscal sin serlo es peor que uno que diga
// claramente lo que es: el cliente lo lleva a su contable, no le sirve, y el problema vuelve.
// Cuando haya secuencias, se le añade el NCF sin rehacer nada de esto.
//
// Las líneas y el cálculo del ITBIS son LOS MISMOS que los de una cotización —mismo modelo de
// renglón, misma regla de sacar el impuesto de dentro del precio— y por eso se importan de
// cotizacion.js en vez de copiarse. Un papel y el otro tienen que cuadrar al céntimo cuando uno
// nace del otro.

import { lineasValidas, cuentasDeLinea, MAX_ITBIS, MONEDAS, hoyISO, ajustesDeCotizacion } from './cotizacion';

const texto = (v, max) => String(v == null ? '' : v).trim().slice(0, max);
const dinero = (v) => { const n = Number(v); return Number.isFinite(n) && n >= 0 ? Math.round(n * 100) / 100 : 0; };
const entero = (v, min, max, porDefecto) => { const n = Math.floor(Number(v)); return Number.isFinite(n) && n >= min && n <= max ? n : porDefecto; };

export const PREFIJO = 'FAC';
export const MAX_NOTA = 700;
export const AVISO_SIN_NCF = 'Documento sin valor fiscal. No válido para crédito fiscal.';

// Pagada o pendiente, nada más. Una factura a medias —con abonos y balance— es otra cosa y
// todavía no hace falta: se decidió empezar por lo que cubre casi todos los casos.
export const ESTADOS_PAGO = [
  { valor: 'pendiente', nombre: 'Pendiente' },
  { valor: 'pagada', nombre: 'Pagada' },
];

const VALORES_PAGO = new Set(ESTADOS_PAGO.map((e) => e.valor));

export const nombreDeEstadoPago = (v) => (ESTADOS_PAGO.find((e) => e.valor === v) || ESTADOS_PAGO[0]).nombre;

// Correlativo estricto: FAC-0001, FAC-0002. Es lo que se espera de un documento de venta, y a
// diferencia del número de una cotización no lleva fecha: una factura se busca por su número.
export function numeroDeFactura(factura) {
  return `${PREFIJO}-${String(entero(factura && factura.numero, 1, 9999999, 1)).padStart(4, '0')}`;
}

const fechaValida = (v) => {
  const s = String(v || '');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
  const d = new Date(`${s}T12:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === s;
};

export function limpiarFactura(factura) {
  const f = factura || {};
  const lineas = lineasValidas(f.lineas);
  const itbisPorciento = entero(f.itbisPorciento, 0, MAX_ITBIS, 0);
  return {
    fecha: fechaValida(f.fecha) ? f.fecha : hoyISO(),
    cliente: texto(f.cliente, 120),
    clienteDireccion: texto(f.clienteDireccion, 160),
    clienteTelefono: texto(f.clienteTelefono, 40).replace(/[^\d+\-() ]/g, ''),
    clienteRnc: texto(f.clienteRnc, 30),
    vendedor: texto(f.vendedor, 80),
    condicionPago: texto(f.condicionPago, 120),
    itbisPorciento,
    itbisIncluido: f.itbisIncluido !== false,
    moneda: MONEDAS.includes(f.moneda) ? f.moneda : '',
    // Descuento y envío vienen de la orden. Sin ellos, facturar una orden con envío daría un
    // total distinto al que pagó el cliente, que es el peor error posible en este papel.
    descuento: dinero(f.descuento),
    envio: dinero(f.envio),
    estadoPago: VALORES_PAGO.has(f.estadoPago) ? f.estadoPago : 'pendiente',
    metodoPago: texto(f.metodoPago, 60),
    referenciaPago: texto(f.referenciaPago, 80),
    nota: texto(f.nota, MAX_NOTA),
    lineas,
    total: totalDeFactura({ ...f, lineas, itbisPorciento }),
  };
}

// Las cuentas del papel. Igual que en una cotización, más el descuento y el envío.
//
// El descuento se resta DESPUÉS del impuesto, no antes, porque así es como se calculó el total
// que el cliente ya pagó en su pedido. Cambiar el orden aquí haría que la factura y la orden
// dijeran cifras distintas por lo mismo.
export function cuentasDeFactura(factura) {
  const f = factura || {};
  const tasa = entero(f.itbisPorciento, 0, MAX_ITBIS, 0);
  const incluido = f.itbisIncluido !== false;
  const lineas = lineasValidas(f.lineas).map((l) => cuentasDeLinea(l, tasa, incluido));
  const subtotal = dinero(lineas.reduce((s, l) => s + l.total, 0));
  const itbis = dinero(lineas.reduce((s, l) => s + l.impuesto, 0));
  const descuento = dinero(f.descuento);
  const envio = dinero(f.envio);
  const total = dinero(Math.max(0, subtotal + itbis - descuento) + envio);
  return { tasa, incluido, lineas, subtotal, itbis, descuento, envio, total };
}

export const totalDeFactura = (factura) => cuentasDeFactura(factura).total;

export const estaPagada = (factura) => limpiarFactura(factura).estadoPago === 'pagada';

// Una factura nueva nace con lo que la tienda ya tiene puesto: quien vende, cómo se cobra y si
// se factura ITBIS. Son los mismos ajustes que usan las cotizaciones, porque son datos de la
// tienda y no del tipo de papel.
export function facturaNueva(settings) {
  const base = ajustesDeCotizacion(settings);
  return {
    fecha: hoyISO(),
    cliente: '',
    clienteDireccion: '',
    clienteTelefono: '',
    clienteRnc: '',
    vendedor: base.vendedor,
    condicionPago: base.condicionPago,
    itbisPorciento: base.itbisPorciento,
    itbisIncluido: true,
    moneda: '',
    descuento: 0,
    envio: 0,
    estadoPago: 'pendiente',
    metodoPago: '',
    referenciaPago: '',
    nota: '',
    lineas: [],
  };
}

// Cómo se pagó, en una línea. Vacío si no se sabe: una factura que dice "Forma de pago: —" no
// informa de nada y le quita sitio a lo que sí.
export function formaDePago(factura) {
  const f = limpiarFactura(factura);
  if (!f.metodoPago) return '';
  return f.referenciaPago ? `${f.metodoPago} · Ref. ${f.referenciaPago}` : f.metodoPago;
}
