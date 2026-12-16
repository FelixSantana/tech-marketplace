// De lo que el dueño escribe en Ajustes al código que entiende Google.
//
// En la tienda la moneda se escribe para que la lea una persona: "RD$ 12,500". Google no lee
// símbolos: schema.org pide `priceCurrency` en ISO 4217, tres letras, "DOP". Las dos cosas son
// necesarias y no son la misma, así que esta es la traducción entre ellas.
//
// Hacía falta por dos fallos de verdad, uno en cada página:
//
//   La portada publicaba sus 42 ofertas con `price` y SIN `priceCurrency`, porque "RD$" no pasa
//   la prueba de código ISO y se omitía el campo. La intención era buena —una moneda inventada
//   es peor que ninguna—, pero una oferta sin moneda no es una oferta a medias: es un error, y
//   Google marcó los 42 productos como no válidos en Fichas de comerciantes.
//
//   La ficha de producto llevaba 'DOP' escrito a mano. Funciona en esta tienda y solo en esta:
//   una copia vendida a alguien que cobre en dólares publicaría pesos dominicanos en cada
//   producto. Es el mismo problema que tenía el prefijo de las claves de Redis antes de que
//   claves.cjs lo recogiera: el nombre de un cliente concreto escrito dentro de la plantilla.
//
// CUANDO NO SE SABE, NO SE INVENTA. Si la moneda configurada no se reconoce, esto devuelve
// cadena vacía y quien llame no debe declarar la oferta. Se pierde el precio en los resultados
// de Google, que se nota y se arregla; publicar la moneda equivocada no se nota y le miente al
// que va a comprar.

const ISO = /^[A-Z]{3}$/;

// Solo símbolos que no admiten dos lecturas. "$" a secas NO está, y es deliberado: en República
// Dominicana significa pesos y en media América significa dólares, y la diferencia son sesenta
// veces el precio. Una tienda que escriba "$" pone el código en MONEDA_ISO y queda resuelto.
const POR_SIMBOLO = {
  'RD$': 'DOP',
  'RD': 'DOP',
  'US$': 'USD',
  'U$S': 'USD',
  '€': 'EUR',
  '£': 'GBP',
  '¥': 'JPY',
};

// El respaldo para una tienda cuya moneda no se reconoce por el símbolo. Es una variable de
// entorno y no un valor fijo por lo mismo que TIENDA_PREFIJO: el código no debe llevar escrito
// el país de un cliente concreto.
function monedaDelEntorno(env) {
  const v = String(((env || {}).MONEDA_ISO) || '').trim().toUpperCase();
  return ISO.test(v) ? v : '';
}

// Devuelve el código ISO 4217, o '' si no hay forma de saberlo.
function monedaIso(currency, env = process.env) {
  const v = String(currency == null ? '' : currency).trim().toUpperCase();
  if (ISO.test(v)) return v;
  if (POR_SIMBOLO[v]) return POR_SIMBOLO[v];
  return monedaDelEntorno(env);
}

module.exports = { monedaIso, POR_SIMBOLO };
