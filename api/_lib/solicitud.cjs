// La copia del SERVIDOR de lo que un visitante manda al pedir una cotización. La del navegador
// está en src/lib/solicitud.js y una prueba cruzada comprueba que las dos no se separan.
//
// ESTA ES LA QUE VALE. La del navegador solo ahorra un viaje: cualquiera puede mandar un POST a
// mano con el cuerpo que se le ocurra, así que el recorte, la limpieza y las comprobaciones se
// repiten aquí sobre lo que llegue.
//
// Lo que entra por aquí NO es una orden. No aparta inventario, no lleva precio y no compromete
// nada: nace como una cotización en estado "solicitada" que el dueño termina de rellenar.

const { MAX_DESCRIPCION, MAX_NOTA } = require('./cotizaciones.cjs');

const LIMITES = {
  nombre: 120,
  telefono: 20,
  empresa: 120,
  rnc: 30,
  correo: 120,
  necesita: 500,
  cantidad: 60,
  plazo: 60,
};

const MINIMO_NECESITA = 10;

const texto = (v, max) => String(v == null ? '' : v).trim().slice(0, max);
const soloDigitos = (v, max) => String(v == null ? '' : v).replace(/\D/g, '').slice(0, max);

const CORREO = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const correoValido = (v) => CORREO.test(String(v || '').trim());

function limpiarSolicitud(body) {
  const b = body || {};
  const correo = texto(b.correo, LIMITES.correo);
  return {
    nombre: texto(b.nombre, LIMITES.nombre),
    telefono: soloDigitos(b.telefono, LIMITES.telefono),
    empresa: texto(b.empresa, LIMITES.empresa),
    rnc: soloDigitos(b.rnc, LIMITES.rnc),
    correo: correoValido(correo) ? correo : '',
    necesita: texto(b.necesita, LIMITES.necesita),
    cantidad: texto(b.cantidad, LIMITES.cantidad),
    plazo: texto(b.plazo, LIMITES.plazo),
  };
}

function faltaEnSolicitud(solicitud) {
  const s = limpiarSolicitud(solicitud);
  if (s.nombre.length < 2) return { campo: 'nombre', mensaje: 'Escribe tu nombre.' };
  if (s.telefono.length < 8) return { campo: 'telefono', mensaje: 'Escribe un WhatsApp donde podamos responderte.' };
  if (s.necesita.length < MINIMO_NECESITA) return { campo: 'necesita', mensaje: 'Cuéntanos qué necesitas, aunque sea en una línea.' };
  return null;
}

const solicitudCompleta = (solicitud) => faltaEnSolicitud(solicitud) === null;

// Todo lo que el cliente escribió, junto, para que el dueño lo lea de una vez.
//
// Va en la nota y no repartido por campos sueltos porque la nota es lo único de la cotización
// que admite texto largo y que el dueño ya mira. Los límites de arriba están calculados para que
// esto quepa entero en MAX_NOTA: si no cupiera, se recortaría en silencio justo la frase donde
// el cliente explica lo que quiere.
function notaDeSolicitud(s) {
  const lineas = ['Solicitud recibida desde la tienda.', '', s.necesita];
  const extra = [];
  if (s.cantidad) extra.push(`Cantidad: ${s.cantidad}`);
  if (s.plazo) extra.push(`Para cuándo: ${s.plazo}`);
  if (s.empresa) extra.push(`Empresa: ${s.empresa}`);
  if (s.correo) extra.push(`Correo: ${s.correo}`);
  if (extra.length) lineas.push('', ...extra);
  return lineas.join('\n').slice(0, MAX_NOTA);
}

// El renglón con el que nace la cotización.
//
// Lleva precio 0 a propósito: nadie ha cotizado nada todavía. El dueño le pone el precio al
// rellenarla, y mientras tanto el documento enseña un total de cero, que es la verdad.
function lineaDeSolicitud(s) {
  const descripcion = s.necesita.length > MAX_DESCRIPCION
    ? `${s.necesita.slice(0, MAX_DESCRIPCION - 1).trimEnd()}…`
    : s.necesita;
  return {
    descripcion,
    // El detalle repite la cantidad tal como la escribió —"unas 10 o 15"— porque el campo
    // numérico del renglón solo admite un número y esa frase se perdería.
    detalle: s.cantidad ? `Cantidad pedida: ${s.cantidad}` : '',
    cantidad: 1,
    precio: 0,
    itbis: false,
  };
}

// La solicitud, con la forma que espera crearCotizacion.
//
// El estado es "solicitada" y no "borrador" para que el dueño distinga de un vistazo lo que
// escribió un cliente de lo que empezó él: son dos cosas distintas y una de ellas tiene a
// alguien esperando respuesta al otro lado.
function cotizacionDeSolicitud(solicitud) {
  const s = limpiarSolicitud(solicitud);
  return {
    cliente: s.empresa ? `${s.nombre} · ${s.empresa}` : s.nombre,
    clienteTelefono: s.telefono,
    clienteRnc: s.rnc,
    nota: notaDeSolicitud(s),
    lineas: [lineaDeSolicitud(s)],
    estado: 'solicitada',
  };
}

// Lo que se le pasa al alta de clientes, con los nombres que usa la agenda (`nombre`,
// `telefono`, `correo`), no con los del pedido (`customerName`, `phone`).
//
// El correo viaja porque esta es la única vía por la que un cliente lo da: en el carrito no se
// pide. Si ya estaba en la agenda sin correo, registrarDePedido le rellena ese hueco.
const clienteDeSolicitud = (solicitud) => {
  const s = limpiarSolicitud(solicitud);
  return { nombre: s.nombre, telefono: s.telefono, rnc: s.rnc, correo: s.correo };
};

module.exports = {
  LIMITES, MINIMO_NECESITA, correoValido,
  limpiarSolicitud, faltaEnSolicitud, solicitudCompleta,
  notaDeSolicitud, lineaDeSolicitud, cotizacionDeSolicitud, clienteDeSolicitud,
};
