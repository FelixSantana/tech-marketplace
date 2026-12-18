// Lo que un visitante manda cuando pide una cotización de algo que no está en el catálogo.
//
// POR QUÉ EXISTE. La tienda sabía vender lo que tiene publicado: carrito, WhatsApp, orden. No
// sabía atender al que escribe "necesito quince laptops para mi oficina", que es justo la venta
// grande. Esa conversación ocurría —o se perdía— fuera del sistema, sin quedar registrada en
// ninguna parte y sin que el cliente entrara en la agenda.
//
// Lo que llega por aquí no es una orden: no aparta inventario, no tiene precio y no promete
// nada. Es el principio de una cotización, que el dueño termina de rellenar en el panel.
//
// Esta copia vive dos veces, como el resto de las reglas de esta tienda: aquí para que el
// formulario avise antes de enviar, y en api/_lib/solicitud.cjs para que el servidor lo
// compruebe de verdad. Una prueba cruzada impide que se separen. LA DEL SERVIDOR ES LA QUE
// VALE: esta solo ahorra un viaje.

// `necesita` cabe en la nota de la cotización, que admite 700 caracteres. El resto de los datos
// —empresa, correo, cantidad, plazo— se escriben también ahí debajo, así que este tope deja
// sitio para ellos. Si creciera, el servidor tendría que recortar y se perdería texto del
// cliente sin que nadie se entere, que es la clase de pérdida que no se descubre nunca.
export const LIMITES = {
  nombre: 120,
  telefono: 20,
  empresa: 120,
  rnc: 30,
  correo: 120,
  necesita: 500,
  cantidad: 60,
  plazo: 60,
};

export const MINIMO_NECESITA = 10;

const texto = (v, max) => String(v == null ? '' : v).trim().slice(0, max);
const soloDigitos = (v, max) => String(v == null ? '' : v).replace(/\D/g, '').slice(0, max);

// Un correo se comprueba de la forma más floja que sigue sirviendo de algo: que tenga una arroba
// con algo a cada lado y un punto detrás. Las reglas estrictas rechazan direcciones válidas y no
// atrapan las falsas —cualquiera escribe a@b.co—, así que el campo es opcional y esto solo evita
// guardar un "no tengo" en la casilla del correo.
const CORREO = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
export const correoValido = (v) => CORREO.test(String(v || '').trim());

export function limpiarSolicitud(body) {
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

// Qué le falta, en el orden en que está el formulario, para poder señalar un solo campo cada
// vez en vez de soltarle una lista de reproches de golpe.
//
// El teléfono se mide en dígitos ya limpios: "809-555-1234" y "8095551234" son el mismo número
// y ninguno de los dos debería dar error por los guiones.
export function faltaEnSolicitud(solicitud) {
  const s = limpiarSolicitud(solicitud);
  if (s.nombre.length < 2) return { campo: 'nombre', mensaje: 'Escribe tu nombre.' };
  if (s.telefono.length < 8) return { campo: 'telefono', mensaje: 'Escribe un WhatsApp donde podamos responderte.' };
  if (s.necesita.length < MINIMO_NECESITA) return { campo: 'necesita', mensaje: 'Cuéntanos qué necesitas, aunque sea en una línea.' };
  return null;
}

export const solicitudCompleta = (solicitud) => faltaEnSolicitud(solicitud) === null;
