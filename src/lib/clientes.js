// Los clientes, en el navegador. El espejo del servidor está en api/_lib/clientes.cjs y una
// prueba cruzada comprueba que los dos no se separan.
//
// Aquí vive lo que el panel necesita para enseñar y buscar; el recorte que de verdad manda es
// el del servidor, porque cualquiera con el token puede saltarse este formulario.
//
// LO IMPORTANTE DEL MODELO: al elegir un cliente en una cotización o una factura, sus datos se
// COPIAN al documento. No se enlazan para releerlos después, igual que una cotización no relee
// el precio del catálogo. Si el cliente se muda, la factura de hace un año tiene que seguir
// diciendo la dirección a la que se entregó.

export const MAX_NOMBRE = 120;
export const MAX_RNC = 30;
export const MAX_TELEFONO = 40;
export const MAX_CORREO = 120;
export const MAX_DIRECCION = 160;
export const MAX_NOTA = 300;
export const MAX_CLIENTES = 1000;

const texto = (v, max) => String(v == null ? '' : v).trim().replace(/\s+/g, ' ').slice(0, max);
const soloDigitos = (v) => String(v == null ? '' : v).replace(/\D/g, '').slice(0, MAX_RNC);

export const clienteNuevo = () => ({ nombre: '', rnc: '', telefono: '', correo: '', direccion: '', nota: '' });

export function limpiarCliente(entrada) {
  const c = entrada || {};
  const nombre = texto(c.nombre, MAX_NOMBRE);
  if (!nombre) return null;
  return {
    nombre,
    rnc: soloDigitos(c.rnc),
    telefono: String(c.telefono == null ? '' : c.telefono).replace(/[^\d+\-() ]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, MAX_TELEFONO),
    correo: texto(c.correo, MAX_CORREO).toLowerCase(),
    direccion: texto(c.direccion, MAX_DIRECCION),
    nota: texto(c.nota, MAX_NOTA),
  };
}

// --- Buscar ---
//
// Sin acentos y sin mayúsculas: nadie escribe «Félix» con tilde con el cliente delante. El
// teléfono y el RNC se buscan por sus dígitos, así que tecleando 8095551234 sale el que está
// guardado como (809) 555-1234.
const plano = (v) => String(v == null ? '' : v).toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');

export function coincide(cliente, consulta) {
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

export const buscarClientes = (lista, consulta) => (Array.isArray(lista) ? lista : []).filter((c) => coincide(c, consulta));

// Los que podrían ser el mismo. No se bloquea el duplicado —una empresa puede tener dos
// sucursales con el mismo RNC—, pero se avisa antes de guardar, que es lo que evita la lista
// con «Juan Pérez» tres veces.
export function posiblesRepetidos(lista, candidato, excluyendoId) {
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

// Lo que se copia dentro del documento, con los nombres de campo que cotizaciones y facturas
// ya usaban: así nada aguas abajo tiene que cambiar.
export function datosParaDocumento(cliente) {
  const c = cliente || {};
  return {
    cliente: texto(c.nombre, MAX_NOMBRE),
    clienteDireccion: texto(c.direccion, MAX_DIRECCION),
    clienteTelefono: String(c.telefono == null ? '' : c.telefono).replace(/[^\d+\-() ]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, MAX_TELEFONO),
    clienteRnc: soloDigitos(c.rnc),
    ...(c.id ? { clienteId: String(c.id).slice(0, 60) } : {}),
  };
}

// Lo mismo, pero para una ORDEN, que llama a sus campos de otra manera —`customerName` y
// `phone`— porque nació antes que todo esto. Una orden no tiene dirección ni RNC propios: la
// dirección vive dentro de `delivery` y el RNC solo aparece cuando se factura.
//
// Esta no tiene espejo en el servidor: allí no hace falta, porque el panel manda los campos ya
// con sus nombres de orden. Un .cjs igual que nadie llama sería código muerto.
export function datosParaOrden(cliente) {
  const c = cliente || {};
  return {
    customerName: texto(c.nombre, MAX_NOMBRE),
    phone: String(c.telefono == null ? '' : c.telefono).replace(/\D/g, '').slice(0, 20),
    clienteId: c.id ? String(c.id).slice(0, 60) : '',
  };
}

// El RNC como se lee en un papel: 1-31-12345-6 para los de nueve dígitos, que son los de una
// persona o un negocio pequeño. Los de once son cédulas y se escriben 001-0000000-0.
export function rncVisible(rnc) {
  const d = soloDigitos(rnc);
  if (d.length === 9) return `${d[0]}-${d.slice(1, 3)}-${d.slice(3, 8)}-${d[8]}`;
  if (d.length === 11) return `${d.slice(0, 3)}-${d.slice(3, 10)}-${d[10]}`;
  return d;
}

// Una línea para enseñar al cliente en una lista, sin repetir el nombre que ya va al lado.
export function resumenDeCliente(cliente) {
  const c = cliente || {};
  return [c.rnc ? `RNC ${rncVisible(c.rnc)}` : '', c.telefono, c.correo, c.direccion].filter(Boolean).join(' · ');
}
