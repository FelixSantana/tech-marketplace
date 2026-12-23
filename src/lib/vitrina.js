// Lo que convierte una lista de productos en un escaparate: destacados, ofertas, urgencia y
// estado del equipo. Cuatro cosas distintas que comparten una regla: NADA se muestra si no es
// cierto. Una oferta inventada o un "últimas unidades" permanente se notan, y lo que se gasta
// es la credibilidad del vendedor, que es lo unico que tiene una tienda de usados.

import { getStockQty } from '../hooks/useCatalog';

// --- Estado del equipo ---
//
// El campo que faltaba. Esta tienda vende equipos de segunda mano y promete en sus sellos que
// "cada equipo se revisa antes de publicarse", pero la ficha no decia el RESULTADO de esa
// revision. Es la primera pregunta de quien compra usado: ¿esta rayado? ¿la bateria aguanta?
//
// Un nivel para poder compararlo de un vistazo, y una nota libre para lo que un nivel no
// cuenta: "Bateria 87%. Marca leve en la tapa." El nivel sin la nota es marketing; la nota es
// lo que convence.
export const NIVELES_DE_ESTADO = [
  { valor: 'nuevo', nombre: 'Nuevo', corto: 'Nuevo' },
  { valor: 'como-nuevo', nombre: 'Como nuevo', corto: 'Como nuevo' },
  { valor: 'muy-bueno', nombre: 'Muy bueno', corto: 'Muy bueno' },
  { valor: 'con-detalles', nombre: 'Con detalles estéticos', corto: 'Con detalles' },
];

const NIVELES = new Set(NIVELES_DE_ESTADO.map((n) => n.valor));
const texto = (v, max) => String(v == null ? '' : v).trim().slice(0, max);

// Devuelve null cuando no hay estado que mostrar. Un producto sin estado no dibuja nada: es
// mejor no decir que decir "sin especificar", que suena a que algo se esconde.
export function estadoDeProducto(producto) {
  const e = (producto && producto.estado) || {};
  const nivel = NIVELES.has(e.nivel) ? e.nivel : '';
  const nota = texto(e.nota, 120);
  if (!nivel && !nota) return null;
  const def = NIVELES_DE_ESTADO.find((n) => n.valor === nivel);
  return { nivel, nota, nombre: def ? def.nombre : '', corto: def ? def.corto : '' };
}

export function limpiarEstado(estado) {
  const nivel = NIVELES.has(estado && estado.nivel) ? estado.nivel : '';
  const nota = texto(estado && estado.nota, 120);
  // Sin nada que decir se guarda vacio, no un objeto con campos en blanco: asi el producto
  // queda como estaba antes de que este campo existiera.
  return nivel || nota ? { nivel, nota } : null;
}

// --- Oferta: precio antes y ahora ---
//
// `precioAntes` es el precio tachado. Solo cuenta si es MAYOR que el actual: un "antes" igual o
// menor no es una oferta, es un error de tecleo, y tacharlo igualmente seria enseñarle al
// cliente un descuento que no existe.
//
// SE COMPARA CONTRA EL PRECIO QUE SE ESTA ENSEÑANDO, sea cual sea. La primera version excluia
// todo producto con variantes —"no hay un precio unico que tachar"—, y era demasiado: con una
// sola variante el precio es unico, y con varias la tarjeta ya enseña "desde X", que es un
// precio concreto contra el que comparar. Una oferta de verdad quedaba sin mostrarse y el dueño
// no tenia forma de entender por que.
//
// En la ficha, con una variante elegida, se compara contra ESA: si el cliente escoge una mas
// cara que el precio anterior, la oferta deja de salir, que es lo correcto —ese "antes" no
// describe esa opcion.
export function ofertaDeProducto(producto, precioActual) {
  if (!producto) return null;
  const antes = Number(producto.precioAntes);
  const ahora = Number(precioActual != null ? precioActual : producto.price);
  if (!Number.isFinite(antes) || !Number.isFinite(ahora) || antes <= ahora || ahora < 0) return null;
  // Se redondea hacia abajo: anunciar 30% cuando es 29,6% es redondear a favor propio.
  const porciento = Math.floor(((antes - ahora) / antes) * 100);
  // Por debajo del 5% el tachado llama mas la atencion que lo que ahorra, y deja sensacion de
  // descuento de mentira.
  if (porciento < 5) return null;
  return { antes, ahora, porciento };
}

// --- Precio a consultar ---
//
// Un producto con precio 0 no es un producto gratis: es un producto al que todavia no se le ha
// puesto precio. Hasta ahora la tarjeta decia "RD$ 0" con el boton de comprar activo, y el
// pedido se creaba por cero pesos. Un precio mal tecleado se convertia en una venta regalada.
//
// En vez de esconder el producto —a veces se publica antes de tener el precio cerrado, que es
// media vida de un revendedor— se enseña "Precio a consultar" y solo se deja preguntar por
// WhatsApp. El servidor rechaza lo mismo, porque la tarjeta no es una cerradura.
export const TEXTO_SIN_PRECIO = 'Precio a consultar';

export function precioAConsultar(valor) {
  const n = Number(valor);
  return !Number.isFinite(n) || n <= 0;
}

// --- Por encargo ---
//
// Un producto que no se tiene en el almacen pero se consigue. Es media vida de un revendedor:
// el cliente pide, y ENTONCES se compra al proveedor. Hasta ahora eso obligaba a mentir en el
// stock —poner un 5 de unidades que no existen— o a publicarlo como agotado, que es decirle al
// cliente que no se moleste.
//
// Un producto por encargo no tiene stock, asi que no se agota, no avisa de "ultimas unidades",
// no aparta unidades y no descuenta inventario al completar la orden. Lo que si hace es decir
// cuanto tarda, que es la unica pregunta que le queda al cliente.
export const PLAZO_POR_DEFECTO = 'Se consigue en 24 a 48 horas';
export const MAX_PLAZO = 80;
// Tope de unidades pedibles de algo que todavia hay que ir a comprar. Sin ningun limite, un
// error de tecleo se convierte en un pedido de 500 laptops que hay que cancelar a mano.
export const MAX_POR_ENCARGO = 20;

export const esPorEncargo = (producto) => Boolean(producto && producto.porEncargo);

export function plazoDeEncargo(producto) {
  if (!esPorEncargo(producto)) return '';
  return texto(producto.plazoEncargo, MAX_PLAZO) || PLAZO_POR_DEFECTO;
}

export function limpiarEncargo(porEncargo, plazo) {
  if (!porEncargo) return null;
  return { porEncargo: true, plazoEncargo: texto(plazo, MAX_PLAZO) };
}

// --- Urgencia: últimas unidades ---
//
// Automatico, a partir del stock que ya se lleva. Es la unica de las cuatro que no da trabajo
// al dueño, y la unica que no puede mentir por descuido: si dice que quedan dos, quedan dos.
export const UMBRAL_POCAS = 2;

export function quedanPocas(producto) {
  // Lo que se trae por encargo no tiene unidades que se acaben: "quedan 2" seria inventarse
  // una urgencia que no existe, que es justo lo que esta tienda no puede permitirse.
  if (esPorEncargo(producto)) return false;
  // Un servicio tampoco. El numero que lleva un mantenimiento no son unidades en un almacen:
  // es lo que el dueño escribio para que el boton no se le apagara. "Quedan 2 mantenimientos"
  // es una urgencia inventada, y la de verdad —que no le quede agenda— no esta en ese numero.
  if (esServicio(producto)) return false;
  const stock = getStockQty(producto);
  return stock > 0 && stock <= UMBRAL_POCAS;
}

export function textoDePocas(producto) {
  const stock = getStockQty(producto);
  if (!quedanPocas(producto)) return '';
  return stock === 1 ? 'Queda 1' : `Quedan ${stock}`;
}

// --- Destacados ---
//
// El dueño elige que va primero. Antes el orden lo decidia el codigo y "Recomendados" no
// recomendaba nada: era el orden en que estaban guardados.
//
// El tope existe porque destacar todo es no destacar nada: pasados cuatro, la primera fila deja
// de significar algo y el cliente vuelve a ver una lista cualquiera.
export const MAX_DESTACADOS = 4;

export const esDestacado = (producto) => Boolean(producto && producto.destacado);

// Un servicio no es un producto. Copia de api/_lib/vitrina.cjs, donde esta el porque: cambia
// el tipo que se declara en los datos estructurados, no lo que ve el visitante.
export const esServicio = (producto) => Boolean(producto && producto.esServicio);

export function contarDestacados(productos) {
  return (Array.isArray(productos) ? productos : []).filter(esDestacado).length;
}

// Los destacados primero, el resto en el orden que traian. Estable a proposito: dentro de cada
// grupo no se reordena nada, asi que el dueño sigue reconociendo su catalogo.
//
// Solo se aplica al orden "Recomendados". Si alguien pide "de menor a mayor precio", quiere eso
// y no los destacados colados arriba: un orden que no obedece se siente roto.
export function destacadosPrimero(productos) {
  const lista = Array.isArray(productos) ? productos : [];
  return [...lista.filter(esDestacado), ...lista.filter((p) => !esDestacado(p))];
}
