// Lo que el SERVIDOR necesita saber del escaparate. La version del navegador esta en
// src/lib/vitrina.js; aqui solo esta lo que hace falta para el HTML y los datos estructurados,
// y una prueba comprueba que las dos no se separan.

// schema.org tiene un vocabulario para el estado de lo que se vende, y Google lo usa: en los
// resultados de compras distingue nuevo de usado. Decirlo es gratis y es exactamente lo que
// busca quien compra de segunda mano.
//
// "Con detalles esteticos" es UsedCondition, no DamagedCondition: un equipo con una marca en
// la tapa no esta dañado, y declararlo asi espantaria compras que no tenia por que espantar.
const CONDICION = {
  nuevo: 'https://schema.org/NewCondition',
  'como-nuevo': 'https://schema.org/UsedCondition',
  'muy-bueno': 'https://schema.org/UsedCondition',
  'con-detalles': 'https://schema.org/UsedCondition',
};

// Sin estado declarado no se afirma nada. Suponer "nuevo" por defecto en una tienda de usados
// seria mentir en los resultados de Google, que es donde mas caro sale.
const condicionDe = (producto) => CONDICION[producto && producto.estado && producto.estado.nivel] || '';

// Mismas reglas que ofertaDeProducto en el navegador. Se compara contra el precio que se
// enseña —con variantes, el minimo—, no se excluyen los productos con variantes: un "antes" que no supera al precio de
// hoy, o que no llega al 5%, no es una oferta.
const MINIMO_DESCUENTO = 5;

function ofertaDe(producto, precioAhora) {
  if (!producto) return null;
  const antes = Number(producto.precioAntes);
  const ahora = Number(precioAhora != null ? precioAhora : producto.price);
  if (!Number.isFinite(antes) || !Number.isFinite(ahora) || antes <= ahora || ahora < 0) return null;
  const porciento = Math.floor(((antes - ahora) / antes) * 100);
  return porciento < MINIMO_DESCUENTO ? null : { antes, ahora, porciento };
}

// El texto corto de cada nivel, el mismo que NIVELES_DE_ESTADO en el navegador. Una prueba
// cruzada comprueba que no se separan: si lo hicieran, el HTML servido y el que pinta React
// dirian cosas distintas durante el parpadeo.
const CORTO = {
  nuevo: 'Nuevo',
  'como-nuevo': 'Como nuevo',
  'muy-bueno': 'Muy bueno',
  'con-detalles': 'Con detalles',
};

function estadoDe(producto) {
  const e = (producto && producto.estado) || {};
  const nivel = CORTO[e.nivel] ? e.nivel : '';
  const nota = String(e.nota == null ? '' : e.nota).trim().slice(0, 120);
  return nivel || nota ? { nivel, corto: CORTO[nivel] || '', nota } : null;
}

const esDestacado = (producto) => Boolean(producto && producto.destacado);

// El mismo orden que ve el visitante en "Recomendados". Si el HTML servido ordenara distinto,
// el rastreador y la persona verian catalogos diferentes.
function destacadosPrimero(productos) {
  const lista = Array.isArray(productos) ? productos : [];
  return [...lista.filter(esDestacado), ...lista.filter((p) => !esDestacado(p))];
}

const UMBRAL_POCAS = 2;

// Precio 0 no es gratis: es un producto al que todavia no se le ha puesto precio. Ni se
// anuncia como oferta, ni se declara en los datos estructurados, ni se promete en la vista
// previa de WhatsApp. Mismo texto que usa el navegador (src/lib/vitrina.js).
const TEXTO_SIN_PRECIO = 'Precio a consultar';

// Por encargo: no se tiene, se consigue. Mismas reglas que en el navegador
// (src/lib/vitrina.js): no se agota, no avisa de ultimas unidades y no descuenta inventario.
const PLAZO_POR_DEFECTO = 'Se consigue en 24 a 48 horas';
const MAX_PLAZO = 80;
const esPorEncargo = (producto) => Boolean(producto && producto.porEncargo);
const plazoDeEncargo = (producto) => (esPorEncargo(producto)
  ? String(producto.plazoEncargo == null ? '' : producto.plazoEncargo).trim().slice(0, MAX_PLAZO) || PLAZO_POR_DEFECTO
  : '');
const precioAConsultar = (valor) => { const n = Number(valor); return !Number.isFinite(n) || n <= 0; };

// Un servicio no es un producto, y a Google hay que decirselo con otra palabra.
//
// Esta tienda publica tres servicios —mantenimiento de CPU, mantenimiento de laptop y
// desarrollo de software— en el mismo sitio que los monitores, porque para el dueño y para el
// cliente son lo mismo: algo que se pide por WhatsApp. Para el vocabulario de Google no lo son.
// Un `Product` admite codigo de barras, condicion y existencias, y los tres campos se le
// reclaman a quien no los declara; un mantenimiento de laptop no tiene codigo de barras ni
// esta "nuevo" ni hay tres en el almacen. Declarandolos `Service` esos avisos no se pueden ni
// plantear, y lo que queda —nombre, descripcion, quien lo presta y cuanto cuesta— es verdad.
//
// Es una casilla y no una categoria adivinada: "Servicios" es un nombre que escribio ESTE
// dueño, y la siguiente tienda que use este codigo la llamara de otra forma o no la tendra.
const esServicio = (producto) => Boolean(producto && producto.esServicio);

module.exports = { CONDICION, CORTO, estadoDe, condicionDe, ofertaDe, esDestacado, destacadosPrimero, UMBRAL_POCAS, MINIMO_DESCUENTO, TEXTO_SIN_PRECIO, precioAConsultar, PLAZO_POR_DEFECTO, MAX_PLAZO, esPorEncargo, plazoDeEncargo, esServicio };
