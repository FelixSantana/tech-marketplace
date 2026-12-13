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

// Lo que se GUARDA son dos cosas: pendiente o pagada. El "a medias" no se guarda, se calcula a
// partir de los abonos, y por eso no está en esta lista: dos sitios donde apuntar lo mismo se
// contradicen el día que uno se actualiza y el otro no. La casilla de la factura sigue siendo
// la del dueño —"esto está cobrado"— y los abonos son el dinero que entró de verdad.
export const ESTADOS_PAGO = [
  { valor: 'pendiente', nombre: 'Pendiente' },
  { valor: 'pagada', nombre: 'Pagada' },
];

const VALORES_PAGO = new Set(ESTADOS_PAGO.map((e) => e.valor));

export const nombreDeEstadoPago = (v) => (ESTADOS_PAGO.find((e) => e.valor === v) || ESTADOS_PAGO[0]).nombre;

// El estado que se enseña, que sí tiene tres: lo que se cobró a medias se llama abonada.
export const nombreDeCobro = (estado) => (estado === 'pagada' ? 'Pagada' : estado === 'parcial' ? 'Abonada' : 'Pendiente');

// Treinta abonos sobran para cualquier venta de esta tienda y ponen un techo a lo que un panel
// con la sesión abierta puede escribir en una factura.
export const MAX_ABONOS = 30;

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

// Los abonos: cada entrega de dinero a cuenta de la factura, con su fecha y su referencia.
//
// Un abono sin monto no es un abono, así que se cae; sin fecha se le pone la de hoy, porque un
// pago sin fecha no se puede cuadrar con el banco. El id lo trae quien lo creó o se inventa
// aquí: sirve para poder borrar el abono equivocado sin tocar los otros.
export function limpiarAbonos(lista) {
  return (Array.isArray(lista) ? lista : [])
    .map((a) => ({
      id: texto(a && a.id, 40) || `ab_${Math.random().toString(36).slice(2, 10)}`,
      fecha: fechaValida(a && a.fecha) ? a.fecha : hoyISO(),
      monto: dinero(a && a.monto),
      metodo: texto(a && a.metodo, 60),
      referencia: texto(a && a.referencia, 80),
    }))
    .filter((a) => a.monto > 0)
    .slice(0, MAX_ABONOS);
}

// Cómo va el cobro de esta factura: cuánto entró, cuánto falta y cómo se llama eso.
//
// La casilla "pagada" manda sobre la suma: si el dueño la marca cobrada, está cobrada aunque no
// haya apuntado ningún abono —así funcionaba antes de que existieran los abonos y así siguen
// funcionando las facturas viejas, que no tienen ninguno—. Al revés también vale: cuando los
// abonos llegan al total, la factura queda pagada sola, sin tener que acordarse de la casilla.
// El balance nunca es negativo: si se abona de más, lo que sobra es un asunto entre el dueño y
// su cliente, no una cifra que este papel deba sacar.
export function cobroDeFactura(factura) {
  const f = factura || {};
  const total = cuentasDeFactura(f).total;
  const abonos = limpiarAbonos(f.abonos);
  const abonado = dinero(abonos.reduce((s, a) => s + a.monto, 0));
  const marcada = f.estadoPago === 'pagada';
  if (marcada) return { total, abonos, abonado: Math.max(abonado, total), balance: 0, estado: 'pagada' };
  const balance = dinero(Math.max(0, total - abonado));
  const estado = balance === 0 && total > 0 ? 'pagada' : abonado > 0 ? 'parcial' : 'pendiente';
  return { total, abonos, abonado, balance, estado };
}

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
    // De qué ficha de la agenda salieron estos datos. La factura se imprime con lo que lleva
    // copiado dentro; esto solo sirve para saber de quién es y para listar sus garantías.
    clienteId: texto(f.clienteId, 60),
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
    abonos: limpiarAbonos(f.abonos),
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

// Cobrada del todo: la casilla marcada o los abonos llegando al total. Las dos cuentan.
export const estaPagada = (factura) => cobroDeFactura(factura).estado === 'pagada';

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
    clienteId: '',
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
    abonos: [],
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
