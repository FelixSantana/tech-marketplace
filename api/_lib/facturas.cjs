// Lo que el SERVIDOR hace con las facturas. La versión del navegador está en src/lib/factura.js
// y una prueba cruzada comprueba que las dos no se separan.
//
// SIN VALOR FISCAL, y dicho en el propio papel: en la República Dominicana una factura fiscal
// lleva un NCF autorizado por la DGII. Esta tienda todavía no los tiene, y un documento que
// PAREZCA fiscal sin serlo es peor que uno que diga claramente lo que es.

const { FACTURAS_KEY } = require('./claves.cjs');
// Todas en una sola clave, como las órdenes y las cotizaciones. El tope evita que crezca sin
// freno; una factura ocupa poco, así que cabe bastante más historia que de cotizaciones.
const MAX_GUARDADAS = 1000;
const MAX_ITBIS = 100;
const MAX_NOTA = 700;
const MONEDAS = ['RD$', 'US$', 'EUR'];
const ESTADOS_PAGO = ['pendiente', 'pagada'];
const MAX_ABONOS = 30;

const { lineasValidas, cuentasDe } = require('./cotizaciones.cjs');

const texto = (v, max) => String(v == null ? '' : v).trim().slice(0, max);
const dinero = (v) => { const n = Number(v); return Number.isFinite(n) && n >= 0 ? Math.round(n * 100) / 100 : 0; };
const entero = (v, min, max, porDefecto) => { const n = Math.floor(Number(v)); return Number.isFinite(n) && n >= min && n <= max ? n : porDefecto; };
const hoyISO = () => new Date().toISOString().slice(0, 10);
const fechaValida = (v) => {
  const s = String(v || '');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
  const d = new Date(`${s}T12:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === s;
};

const numeroVisible = (numero) => `FAC-${String(entero(numero, 1, 9999999, 1)).padStart(4, '0')}`;

// Los abonos a cuenta. Un abono sin monto no es un abono y se cae; sin fecha se le pone la de
// hoy, porque un pago sin fecha no se puede cuadrar con el banco. El id es para poder borrar el
// equivocado sin tocar los otros, y si viene sin él se le pone uno aquí.
// Igual que en src/lib/factura.js, y la prueba cruzada vigila que no se separen.
function limpiarAbonos(lista) {
  return (Array.isArray(lista) ? lista : [])
    .map((a) => ({
      id: texto(a && a.id, 40) || `ab_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`,
      fecha: fechaValida(a && a.fecha) ? a.fecha : hoyISO(),
      monto: dinero(a && a.monto),
      metodo: texto(a && a.metodo, 60),
      referencia: texto(a && a.referencia, 80),
    }))
    .filter((a) => a.monto > 0)
    .slice(0, MAX_ABONOS);
}

// Cuánto entró y cuánto falta. La casilla "pagada" manda sobre la suma —así eran las facturas
// antes de que existieran los abonos, y las viejas no tienen ninguno—, y los abonos que llegan
// al total dejan la factura pagada sin tener que acordarse de la casilla.
function cobroDeFactura(factura) {
  const f = factura || {};
  const total = cuentasDeFactura(f).total;
  const abonos = limpiarAbonos(f.abonos);
  const abonado = dinero(abonos.reduce((s, a) => s + a.monto, 0));
  if (f.estadoPago === 'pagada') return { total, abonos, abonado: Math.max(abonado, total), balance: 0, estado: 'pagada' };
  const balance = dinero(Math.max(0, total - abonado));
  const estado = balance === 0 && total > 0 ? 'pagada' : abonado > 0 ? 'parcial' : 'pendiente';
  return { total, abonos, abonado, balance, estado };
}

// Las cuentas: las mismas que una cotización, más el descuento y el envío que vienen de la
// orden. El descuento se resta DESPUÉS del impuesto, igual que lo calculó la orden: cambiar el
// orden aquí haría que la factura y el pedido dijeran cifras distintas por lo mismo.
function cuentasDeFactura(factura) {
  const f = factura || {};
  const base = cuentasDe(f.lineas, f.itbisPorciento, f.itbisIncluido);
  const descuento = dinero(f.descuento);
  const envio = dinero(f.envio);
  return {
    subtotal: base.subtotal,
    itbis: base.itbis,
    descuento,
    envio,
    total: dinero(Math.max(0, base.subtotal + base.itbis - descuento) + envio),
  };
}

// Lo que el panel puede escribir. Ni `id`, ni `numero`, ni las fechas de creación, ni de qué
// orden o cotización salió: eso lo pone el servidor. Un número de factura repetido es un
// problema de contabilidad que no se arregla después.
function camposDelCuerpo(body) {
  const b = body || {};
  const lineas = lineasValidas(b.lineas);
  const itbisPorciento = entero(b.itbisPorciento, 0, MAX_ITBIS, 0);
  const campos = {
    fecha: fechaValida(b.fecha) ? b.fecha : hoyISO(),
    cliente: texto(b.cliente, 120),
    clienteDireccion: texto(b.clienteDireccion, 160),
    clienteTelefono: texto(b.clienteTelefono, 40).replace(/[^\d+\-() ]/g, ''),
    clienteRnc: texto(b.clienteRnc, 30),
    clienteId: texto(b.clienteId, 60),
    vendedor: texto(b.vendedor, 80),
    condicionPago: texto(b.condicionPago, 120),
    itbisPorciento,
    itbisIncluido: b.itbisIncluido !== false,
    moneda: MONEDAS.includes(b.moneda) ? b.moneda : '',
    descuento: dinero(b.descuento),
    envio: dinero(b.envio),
    estadoPago: ESTADOS_PAGO.includes(b.estadoPago) ? b.estadoPago : 'pendiente',
    metodoPago: texto(b.metodoPago, 60),
    referenciaPago: texto(b.referenciaPago, 80),
    nota: texto(b.nota, MAX_NOTA),
    abonos: limpiarAbonos(b.abonos),
    lineas,
  };
  campos.total = cuentasDeFactura(campos).total;
  return campos;
}

// El número corre del MAYOR que exista, no de cuántas hay: borrar la FAC-0007 no puede hacer
// que la siguiente vuelva a llamarse FAC-0007. Dos facturas con el mismo número en manos de
// dos clientes es exactamente lo que una numeración correlativa existe para evitar.
function siguienteNumero(existentes) {
  const mayor = (Array.isArray(existentes) ? existentes : []).reduce((max, f) => Math.max(max, Number(f && f.numero) || 0), 0);
  return mayor + 1;
}

function crearFactura(body, existentes, origen) {
  const ahora = new Date().toISOString();
  return {
    id: `fac_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
    numero: siguienteNumero(existentes),
    ...camposDelCuerpo(body),
    // De dónde salió, para poder volver atrás dentro de seis meses.
    ...(origen && origen.ordenId ? { ordenId: origen.ordenId } : {}),
    ...(origen && origen.cotizacionId ? { cotizacionId: origen.cotizacionId } : {}),
    createdAt: ahora,
    updatedAt: ahora,
  };
}

// Al editar se conservan id, número, createdAt y el origen. Lo demás se valida desde cero.
function actualizarFactura(actual, body) {
  return {
    ...camposDelCuerpo(body),
    id: actual.id,
    numero: actual.numero,
    ...(actual.ordenId ? { ordenId: actual.ordenId } : {}),
    ...(actual.cotizacionId ? { cotizacionId: actual.cotizacionId } : {}),
    createdAt: actual.createdAt,
    updatedAt: new Date().toISOString(),
  };
}

// --- De una orden a una factura ---
//
// Los renglones de una orden llevan el precio FINAL por unidad, que es lo que el cliente pagó.
// La factura lo toma tal cual y desglosa el impuesto por dentro: el total tiene que coincidir
// al céntimo con lo que ya se cobró, o el papel contradice al pedido.
function desdeOrden(orden, ajustes, productos) {
  const o = orden || {};
  const tasa = entero(ajustes && ajustes.itbisPorciento, 0, MAX_ITBIS, 0);
  const pago = o.pago || {};
  // La garantía sale del catálogo, por el productId que la orden guardó. Un pedido de WhatsApp
  // no la lleva —el cliente no la escribe—, pero el producto sí la tiene escrita, y sin esto la
  // factura de una venta de la tienda saldría sin garantía ninguna y no habría forma de saber
  // hasta cuándo responde. El número de serie no se puede adivinar: se escribe a mano al
  // corregir la factura.
  const porId = {};
  for (const p of Array.isArray(productos) ? productos : []) if (p && p.id) porId[p.id] = p;
  return {
    fecha: hoyISO(),
    cliente: o.customerName,
    clienteDireccion: (o.delivery && o.delivery.direccion) || '',
    clienteTelefono: o.phone,
    // La ficha de la agenda que el pedido dio de alta. Sin esto, la garantía de lo que se vendió
    // por WhatsApp no aparecería en la ficha de ese cliente, que es justo donde se busca.
    clienteId: o.clienteId || '',
    vendedor: (ajustes && ajustes.vendedor) || '',
    condicionPago: (ajustes && ajustes.condicionPago) || '',
    itbisPorciento: tasa,
    itbisIncluido: ajustes ? ajustes.itbisIncluido !== false : true,
    descuento: o.discount,
    envio: o.shipping,
    // El estado de pago de la orden manda: si ya está cobrada, la factura sale PAGADA.
    estadoPago: o.paymentStatus === 'paid' ? 'pagada' : 'pendiente',
    metodoPago: pago.metodo || '',
    referenciaPago: pago.referencia || '',
    lineas: (o.products || []).map((p) => ({
      descripcion: p.variantLabel ? `${p.name} · ${p.variantLabel}` : p.name,
      detalle: '',
      cantidad: p.quantity,
      precio: p.unitPrice,
      // Con tasa configurada, todo lleva impuesto salvo que se quite a mano después. Una orden
      // no guarda qué renglón iba exento, así que se parte de lo normal.
      itbis: tasa > 0,
      ...(p.productId && porId[p.productId] && porId[p.productId].warranty ? { garantia: porId[p.productId].warranty } : {}),
      ...(p.productId ? { productId: p.productId } : {}),
      ...(p.variantId ? { variantId: p.variantId } : {}),
    })),
  };
}

// --- De una cotización a una factura ---
//
// Aquí sí se conserva renglón a renglón lo que llevaba impuesto y lo que no: la cotización lo
// guarda, y el papel que firmó el cliente tiene que ser el mismo que el que se le cobra.
function desdeCotizacion(cotizacion) {
  const c = cotizacion || {};
  return {
    fecha: hoyISO(),
    cliente: c.cliente,
    clienteDireccion: c.clienteDireccion,
    clienteTelefono: c.clienteTelefono,
    // El RNC y la ficha de la que salieron pasan de la cotización a la factura. Es el motivo de
    // que la cotización los guarde aunque no los imprima.
    clienteRnc: c.clienteRnc,
    clienteId: c.clienteId,
    vendedor: c.vendedor,
    condicionPago: c.condicionPago,
    itbisPorciento: c.itbisPorciento,
    itbisIncluido: c.itbisIncluido !== false,
    moneda: c.moneda,
    descuento: 0,
    envio: 0,
    estadoPago: 'pendiente',
    nota: c.nota,
    lineas: (c.lineas || []).map((l) => ({ ...l })),
  };
}

module.exports = {
  FACTURAS_KEY, MAX_GUARDADAS, MAX_ITBIS, MAX_NOTA, MONEDAS, ESTADOS_PAGO, MAX_ABONOS,
  numeroVisible, cuentasDeFactura, limpiarAbonos, cobroDeFactura, camposDelCuerpo, siguienteNumero,
  crearFactura, actualizarFactura, desdeOrden, desdeCotizacion,
};
