// Los clientes de la tienda. Lo que el SERVIDOR hace con ellos; el espejo del navegador está en
// src/lib/clientes.js y una prueba cruzada comprueba que los dos no se separan.
//
// POR QUÉ EXISTE: el nombre, el RNC y el teléfono del cliente se escribían a mano en cada
// cotización y en cada factura. Para un cliente que compra una vez da igual; para el que vuelve
// cada mes significa teclear lo mismo cada vez y equivocarse en el RNC justo el día que hace
// falta que esté bien.
//
// LO QUE NO CAMBIA: los datos SE SIGUEN COPIANDO al documento. El cliente no se "enlaza" para
// leerlo luego, igual que una cotización no relee el precio del catálogo. Si el cliente se muda,
// la factura de hace un año tiene que seguir diciendo la dirección a la que se entregó, no la
// nueva. Lo que se guarda en el documento es una copia, y `clienteId` solo dice de dónde salió.
//
// Cualquiera con el token del panel puede mandar lo que quiera por PUT, así que el recorte de
// textos y los topes se aplican AQUÍ, no en el formulario.

const { CLIENTES_KEY } = require('./claves.cjs');

// Mil clientes en una sola clave de Redis son unos 250 KB: cabe de sobra y evita tener que
// paginar en el panel. Una tienda que pase de mil necesitará otra cosa, y lo sabrá.
const MAX_CLIENTES = 1000;
const MAX_NOMBRE = 120;
const MAX_RNC = 30;
const MAX_TELEFONO = 40;
const MAX_CORREO = 120;
const MAX_DIRECCION = 160;
const MAX_NOTA = 300;

const texto = (v, max) => String(v == null ? '' : v).trim().replace(/\s+/g, ' ').slice(0, max);

// El teléfono se guarda tal como lo escriben —con guiones, paréntesis o espacios— porque así es
// como se lee en voz alta; solo se quita lo que no puede formar parte de un número.
const telefono = (v) => String(v == null ? '' : v)
  .replace(/[^\d+\-() ]/g, ' ')
  // Lo que se quita deja un hueco; sin colapsar, «809-555-1234 ext. 2» acaba con tres espacios
  // seguidos en medio y eso se ve en la factura.
  .replace(/\s+/g, ' ')
  .trim()
  .slice(0, MAX_TELEFONO);

// Solo dígitos: un RNC dominicano son 9 u 11, y la gente lo escribe con guiones (1-31-12345-6).
// Se guardan los dígitos para poder compararlos, y el panel los enseña como quiera.
const soloDigitos = (v) => String(v == null ? '' : v).replace(/\D/g, '').slice(0, MAX_RNC);

// Un cliente sin nombre no es un cliente: es una fila a medias. Devuelve null y quien llama
// decide qué hacer, en vez de guardar un registro en blanco que luego nadie sabe qué era.
function limpiarCliente(entrada) {
  const c = entrada || {};
  const nombre = texto(c.nombre, MAX_NOMBRE);
  if (!nombre) return null;
  return {
    nombre,
    rnc: soloDigitos(c.rnc),
    telefono: telefono(c.telefono),
    correo: texto(c.correo, MAX_CORREO).toLowerCase(),
    direccion: texto(c.direccion, MAX_DIRECCION),
    // Lo que hay que recordar de ese cliente y no cabe en ningún campo: "paga a 15 días",
    // "facturar siempre a nombre de la empresa", "prefiere que lo llamen por la tarde".
    nota: texto(c.nota, MAX_NOTA),
  };
}

function crearCliente(body) {
  const campos = limpiarCliente(body);
  if (!campos) return null;
  const ahora = new Date().toISOString();
  return { id: `cli_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`, ...campos, createdAt: ahora, updatedAt: ahora };
}

// Al editar se conservan id y createdAt; lo demás se vuelve a validar desde cero.
function actualizarCliente(actual, body) {
  const campos = limpiarCliente(body);
  if (!campos) return null;
  return { ...campos, id: actual.id, createdAt: actual.createdAt, updatedAt: new Date().toISOString() };
}

// --- Buscar ---
//
// Sin acentos y sin mayúsculas, porque nadie escribe «Félix Santana» con tilde cuando tiene al
// cliente delante esperando. El teléfono y el RNC se buscan por sus dígitos: tecleando 8095551234
// aparece el que está guardado como (809) 555-1234.
const plano = (v) => String(v == null ? '' : v).toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');

function coincide(cliente, consulta) {
  const q = plano(consulta).trim();
  if (!q) return true;
  const c = cliente || {};
  const digitos = q.replace(/\D/g, '');
  if (digitos.length >= 3) {
    const suyos = `${String(c.telefono || '').replace(/\D/g, '')} ${String(c.rnc || '')}`;
    if (suyos.includes(digitos)) return true;
  }
  return `${plano(c.nombre)} ${plano(c.correo)} ${plano(c.direccion)}`.includes(q);
}

const buscarClientes = (lista, consulta) => (Array.isArray(lista) ? lista : []).filter((c) => coincide(c, consulta));

// Los que podrían ser el mismo que se está dando de alta.
//
// NO se bloquea el duplicado: una empresa puede tener dos sucursales con el mismo RNC, y un
// padre y un hijo el mismo teléfono. Lo que se hace es avisar antes de guardar, que es lo que
// evita la lista con «Juan Pérez» tres veces sin que nadie prohíba nada.
function posiblesRepetidos(lista, candidato, excluyendoId) {
  const c = limpiarCliente(candidato);
  if (!c) return [];
  const nombre = plano(c.nombre);
  const tel = c.telefono.replace(/\D/g, '');
  return (Array.isArray(lista) ? lista : []).filter((o) => {
    if (!o || o.id === excluyendoId) return false;
    if (c.rnc && String(o.rnc || '') === c.rnc) return true;
    if (tel && String(o.telefono || '').replace(/\D/g, '') === tel) return true;
    return plano(o.nombre) === nombre;
  });
}

// Lo que se copia dentro de una cotización o una factura. Los nombres de los campos son los que
// esos documentos ya usaban, para que nada tenga que cambiar aguas abajo.
function datosParaDocumento(cliente) {
  const c = cliente || {};
  return {
    cliente: texto(c.nombre, MAX_NOMBRE),
    clienteDireccion: texto(c.direccion, MAX_DIRECCION),
    clienteTelefono: telefono(c.telefono),
    clienteRnc: soloDigitos(c.rnc),
    ...(c.id ? { clienteId: String(c.id).slice(0, 60) } : {}),
  };
}

// --- El cliente que llega con un pedido ---
//
// Cada pedido trae un nombre y un WhatsApp escritos por el propio cliente. Dejarlos solo dentro
// del pedido significa que, para cotizarle algo a ese mismo cliente dos semanas después, hay que
// ir a buscar su pedido y copiar el teléfono a mano. Así que el pedido da de alta al cliente.
//
// SE COMPARA POR EL TELÉFONO, y por sus últimos DIEZ dígitos. La tienda guarda 18095551234 —con
// el 1 de país que pone el formulario de WhatsApp— y el dueño escribe (809) 555-1234. Comparando
// las cadenas enteras, el mismo cliente entra dos veces; comparando los últimos diez, es uno.
// Diez porque un número dominicano son diez dígitos: 809/829/849 más siete.
const COLA = 10;
const MIN_DIGITOS = 8;

function colaDeTelefono(v) {
  const d = String(v == null ? '' : v).replace(/\D/g, '');
  return d.length >= MIN_DIGITOS ? d.slice(-COLA) : '';
}

const buscarPorTelefono = (lista, tel) => {
  const cola = colaDeTelefono(tel);
  if (!cola) return null;
  return (Array.isArray(lista) ? lista : []).find((c) => c && colaDeTelefono(c.telefono) === cola) || null;
};

// Da de alta al cliente de un pedido, o completa el que ya existe.
//
// AL QUE YA EXISTE NO SE LE PISA NADA. Solo se le rellenan los huecos: si el dueño le corrigió el
// nombre a «Ferretería del Este SRL» porque el cliente escribió «ferreteria este», un pedido
// nuevo no puede devolverlo a como estaba. Lo único que se añade es lo que falta —una dirección
// donde no había ninguna—, que siempre es ganar algo y nunca perderlo.
//
// Devuelve { lista, cliente, creado }. `lista` es nueva si algo cambió y la misma si no, para que
// quien llama sepa si tiene que guardar. Con la agenda llena devuelve cliente null: un pedido
// jamás puede fallar porque la lista de clientes esté a tope.
function registrarDePedido(lista, datos) {
  const actual = Array.isArray(lista) ? lista : [];
  const d = datos || {};
  const existente = buscarPorTelefono(actual, d.telefono);

  if (existente) {
    const huecos = {};
    if (!existente.direccion && texto(d.direccion, MAX_DIRECCION)) huecos.direccion = texto(d.direccion, MAX_DIRECCION);
    if (!existente.correo && texto(d.correo, MAX_CORREO)) huecos.correo = texto(d.correo, MAX_CORREO).toLowerCase();
    if (!Object.keys(huecos).length) return { lista: actual, cliente: existente, creado: false };
    const puesto = { ...existente, ...huecos, updatedAt: new Date().toISOString() };
    return { lista: actual.map((c) => (c && c.id === existente.id ? puesto : c)), cliente: puesto, creado: false };
  }

  if (actual.length >= MAX_CLIENTES) return { lista: actual, cliente: null, creado: false };
  const nuevo = crearCliente(d);
  if (!nuevo) return { lista: actual, cliente: null, creado: false };
  return { lista: [...actual, nuevo], cliente: nuevo, creado: true };
}

module.exports = {
  CLIENTES_KEY, MAX_CLIENTES, MAX_NOMBRE, MAX_RNC, MAX_TELEFONO, MAX_CORREO, MAX_DIRECCION, MAX_NOTA,
  limpiarCliente, crearCliente, actualizarCliente,
  coincide, buscarClientes, posiblesRepetidos, datosParaDocumento,
  colaDeTelefono, buscarPorTelefono, registrarDePedido,
};
