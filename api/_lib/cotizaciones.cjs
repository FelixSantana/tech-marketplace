// Lo que el SERVIDOR hace con las cotizaciones. La version del navegador esta en
// src/lib/cotizacion.js, y una prueba cruzada comprueba que las dos no se separan.
//
// Esto es lo que vale: cualquiera con el token del panel puede mandar un PUT a mano, asi que el
// recorte de textos, el tope de lineas y el total se recalculan AQUI. El total que llega en el
// cuerpo se ignora por completo —se suma de las lineas— para que no pueda guardarse un papel
// cuyos renglones no cuadren con su propio total.

const { COTIZACIONES_KEY } = require('./claves.cjs');
// Las cotizaciones viven todas en una sola clave, como las ordenes. El tope existe para que esa
// clave no crezca sin freno: pasadas 500 se cae la mas vieja.
const MAX_GUARDADAS = 500;
const MAX_LINEAS = 25;
const MAX_DESCRIPCION = 160;
const MAX_DETALLE = 120;
const MAX_GARANTIA = 60;
const MAX_SERIE = 60;
const MAX_CANTIDAD = 9999;
const MAX_NOTA = 700;
const VALIDEZ_POR_DEFECTO = 30;
const MAX_VALIDEZ = 365;
const MAX_ITBIS = 100;
const MONEDAS = ['RD$', 'US$', 'EUR'];
// "solicitada" es lo que escribe un cliente desde la tienda, antes de que el dueño le ponga
// precio. Va primera porque es donde empieza el ciclo, y separada de "borrador" a proposito:
// un borrador lo empezo el dueño y puede esperar; una solicitud tiene a alguien esperando
// respuesta al otro lado.
const ESTADOS = ['solicitada', 'borrador', 'enviada', 'aceptada', 'rechazada'];

const texto = (v, max) => String(v == null ? '' : v).trim().slice(0, max);
const dinero = (v) => { const n = Number(v); return Number.isFinite(n) && n >= 0 ? Math.round(n * 100) / 100 : 0; };
const entero = (v, min, max, porDefecto) => { const n = Math.floor(Number(v)); return Number.isFinite(n) && n >= min && n <= max ? n : porDefecto; };
const hoyISO = () => new Date().toISOString().slice(0, 10);

// Que tenga forma de fecha no basta: `2026-02-30` se traga sin quejarse y sale convertida en el
// 2 de marzo. Se comprueba que vuelva a escribirse igual. Ver src/lib/cotizacion.js.
const fechaValida = (v) => {
  const s = String(v || '');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
  const d = new Date(`${s}T12:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === s;
};

function limpiarLinea(linea) {
  const l = linea || {};
  const limpia = {
    descripcion: texto(l.descripcion, MAX_DESCRIPCION),
    detalle: texto(l.detalle, MAX_DETALLE),
    cantidad: entero(l.cantidad, 1, MAX_CANTIDAD, 1),
    precio: dinero(l.precio),
    itbis: Boolean(l.itbis),
  };
  // La garantia va en su propio campo y no dentro de `detalle`: asi el panel puede restar
  // fechas y decir cuanto le queda. El texto sigue siendo libre, porque es lo que se imprime.
  const garantia = texto(l.garantia, MAX_GARANTIA);
  // Un numero de serie por renglon: es lo que identifica el aparato cuando alguien vuelve con
  // el a reclamar.
  const serie = texto(l.serie, MAX_SERIE);
  if (garantia) limpia.garantia = garantia;
  if (serie) limpia.serie = serie;
  const productId = texto(l.productId, 100);
  const variantId = texto(l.variantId, 100);
  if (productId) limpia.productId = productId;
  if (variantId) limpia.variantId = variantId;
  return limpia;
}

const lineasValidas = (lineas) => (Array.isArray(lineas) ? lineas : []).map(limpiarLinea).filter((l) => l.descripcion).slice(0, MAX_LINEAS);

// Las mismas tres columnas que en el navegador: TOTAL (sin impuesto), ITBIS de la linea y
// VALOR. Y la misma regla: el ITBIS SE SACA DE DENTRO del precio, porque los precios del
// catalogo son los finales. Ver src/lib/cotizacion.js, donde esta el porque entero.
function cuentasDe(lineas, itbisPorciento, itbisIncluido) {
  const tasa = entero(itbisPorciento, 0, MAX_ITBIS, 0);
  const incluido = itbisIncluido !== false;
  const calculadas = lineasValidas(lineas).map((l) => {
    const gravada = l.itbis && tasa > 0;
    if (!gravada) { const total = dinero(l.cantidad * l.precio); return { total, impuesto: 0, valor: total }; }
    if (incluido) {
      const total = dinero(dinero(l.precio / (1 + tasa / 100)) * l.cantidad);
      const valor = dinero(l.cantidad * l.precio);
      return { total, impuesto: dinero(valor - total), valor };
    }
    const total = dinero(l.cantidad * l.precio);
    const impuesto = dinero(total * (tasa / 100));
    return { total, impuesto, valor: dinero(total + impuesto) };
  });
  const subtotal = dinero(calculadas.reduce((s, l) => s + l.total, 0));
  const itbis = dinero(calculadas.reduce((s, l) => s + l.impuesto, 0));
  return { subtotal, itbis, total: dinero(subtotal + itbis) };
}

const totalDe = (lineas, itbisPorciento, itbisIncluido) => cuentasDe(lineas, itbisPorciento, itbisIncluido).total;

// Los campos que el panel puede escribir. Ni `id`, ni `numero`, ni `sufijo`, ni `ordenId`, ni
// las fechas de creacion: esos los pone el servidor y no se aceptan del cuerpo, porque un
// numero repetido convierte dos papeles distintos en el mismo documento a ojos del cliente, y
// un `ordenId` escrito a mano dejaria una cotizacion apuntando a una orden que no existe.
function camposDelCuerpo(body) {
  const b = body || {};
  const lineas = lineasValidas(b.lineas);
  const itbisPorciento = entero(b.itbisPorciento, 0, MAX_ITBIS, 0);
  return {
    fecha: fechaValida(b.fecha) ? b.fecha : hoyISO(),
    cliente: texto(b.cliente, 120),
    clienteDireccion: texto(b.clienteDireccion, 160),
    clienteTelefono: texto(b.clienteTelefono, 40).replace(/[^\d+\-() ]/g, ''),
    // No se imprime en la cotizacion, pero viaja con ella: al convertirla en factura ahi si se
    // imprime, y preguntarlo entonces seria preguntar dos veces lo mismo.
    clienteRnc: texto(b.clienteRnc, 30).replace(/\D/g, ''),
    clienteId: texto(b.clienteId, 60),
    vendedor: texto(b.vendedor, 80),
    validezDias: entero(b.validezDias, 1, MAX_VALIDEZ, VALIDEZ_POR_DEFECTO),
    condicionPago: texto(b.condicionPago, 120),
    itbisPorciento,
    itbisIncluido: b.itbisIncluido !== false,
    moneda: MONEDAS.includes(b.moneda) ? b.moneda : '',
    nota: texto(b.nota, MAX_NOTA),
    estado: ESTADOS.includes(b.estado) ? b.estado : 'borrador',
    lineas,
    total: totalDe(lineas, itbisPorciento, b.itbisIncluido !== false),
  };
}

// El numero corre del MAYOR que exista, no de cuantas hay: borrar la #0007 no puede hacer que la
// siguiente vuelva a llamarse #0007. Dos papeles con el mismo numero en manos de dos clientes es
// un problema que no se arregla despues.
function siguienteNumero(existentes) {
  const mayor = (Array.isArray(existentes) ? existentes : []).reduce((max, c) => Math.max(max, Number(c && c.numero) || 0), 0);
  return mayor + 1;
}

function letraDeOrden(indice) {
  let n = Math.max(0, Math.floor(Number(indice) || 0));
  let letras = '';
  do {
    letras = String.fromCharCode(65 + (n % 26)) + letras;
    n = Math.floor(n / 26) - 1;
  } while (n >= 0);
  return letras;
}

// La letra del numero: 20261120-A, -B, -C segun el orden dentro de ESE dia.
//
// Se calcula contando las que YA existen con esa fecha y se GUARDA. No se recalcula al
// imprimir: si se hiciera, borrar una cotizacion le cambiaria el numero a otra que ya esta en
// manos de un cliente. Dos letras iguales el mismo dia solo pueden pasar si se borra una y se
// crea otra despues, y entre esas dos la que importa —la entregada— ya no existe.
function sufijoDelDia(existentes, fecha, excluyendoId) {
  const delDia = (Array.isArray(existentes) ? existentes : []).filter((c) => c && c.fecha === fecha && c.id !== excluyendoId);
  return letraDeOrden(delDia.length);
}

function crearCotizacion(body, existentes) {
  const ahora = new Date().toISOString();
  const campos = camposDelCuerpo(body);
  return {
    id: `cot_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
    numero: siguienteNumero(existentes),
    sufijo: sufijoDelDia(existentes, campos.fecha),
    ...campos,
    createdAt: ahora,
    updatedAt: ahora,
  };
}

// Al editar se conservan id, numero y createdAt de la que ya estaba: lo demas se vuelve a
// validar desde cero, igual que al crearla.
//
// La letra solo se recalcula si CAMBIO la fecha, porque entonces el numero entero cambia de dia
// y la letra vieja podria chocar con otra de ese dia nuevo. Si la fecha no se toca, la letra se
// queda: el papel que ya se mando sigue llamandose igual.
function actualizarCotizacion(actual, body, existentes) {
  const campos = camposDelCuerpo(body);
  const cambioDeDia = campos.fecha !== actual.fecha;
  return {
    ...campos,
    id: actual.id,
    numero: actual.numero,
    // Los enlaces a lo que salio de esta cotizacion sobreviven a cualquier edicion.
    ...(actual.ordenId ? { ordenId: actual.ordenId } : {}),
    ...(actual.facturaId ? { facturaId: actual.facturaId } : {}),
    sufijo: cambioDeDia || !actual.sufijo ? sufijoDelDia(existentes, campos.fecha, actual.id) : actual.sufijo,
    createdAt: actual.createdAt,
    updatedAt: new Date().toISOString(),
  };
}

// El numero que sale impreso: 20261120-A. Mismo calculo que en el navegador
// (src/lib/cotizacion.js), y una prueba cruzada comprueba que no se separan.
function numeroDeCotizacion(cotizacion) {
  const c = cotizacion || {};
  const fecha = fechaValida(c.fecha) ? c.fecha : hoyISO();
  const sufijo = texto(c.sufijo, 4).toUpperCase() || letraDeOrden(entero(c.numero, 1, 9999999, 1) - 1);
  return `${fecha.replace(/-/g, '')}-${sufijo}`;
}

// Las lineas de la cotizacion, tal como las quiere una orden.
//
// Se manda el PRECIO FINAL de cada renglon —el que lleva el ITBIS dentro—, no la base: la orden
// cobra lo que se le prometio al cliente en el papel, y su total tiene que coincidir al centimo
// con el de la cotizacion. Desglosar el impuesto es cosa del documento, no del cobro.
//
// Una linea del catalogo viaja con su productId para que el inventario se descuente al
// completar la orden. Una linea escrita a mano viaja sin el, y entonces es una linea suelta:
// cuenta para el total y no toca el almacen.
function lineasParaOrden(cotizacion) {
  return ((cotizacion && cotizacion.lineas) || []).map((l) => ({
    ...(l.productId ? { productId: l.productId } : {}),
    ...(l.variantId ? { variantId: l.variantId } : {}),
    name: l.descripcion,
    quantity: l.cantidad,
    unitPrice: l.precio,
  }));
}

module.exports = {
  lineasParaOrden, numeroDeCotizacion,
  COTIZACIONES_KEY, MAX_GUARDADAS, MAX_LINEAS, MAX_DESCRIPCION, MAX_NOTA, MAX_DETALLE, MAX_GARANTIA, MAX_SERIE, VALIDEZ_POR_DEFECTO, MAX_ITBIS, MONEDAS, ESTADOS,
  limpiarLinea, lineasValidas, cuentasDe, totalDe, camposDelCuerpo,
  siguienteNumero, letraDeOrden, sufijoDelDia, crearCotizacion, actualizarCotizacion,
};
