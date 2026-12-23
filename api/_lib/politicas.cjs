// Lo que cuesta que llegue y qué pasa si lo devuelven, en el lenguaje que entiende Google.
//
// Son los dos datos que Search Console pide en Fichas de comerciantes y que esta tienda no
// declaraba. No es un adorno: un producto sin ellos compite en los resultados de compras contra
// otro que sí dice "envío RD$250, devolución en 7 días", y pierde.
//
// LA REGLA DE TODO ESTE ARCHIVO, QUE ES LA MISMA DE moneda.cjs Y negocio-schema.cjs: lo que el
// dueño no ha dicho NO SE PUBLICA. Aquí no hay valores por defecto razonables. "7 días de
// devolución" no es un supuesto prudente: es una promesa que el dueño tendría que cumplir sin
// haberla hecho nunca, y que el cliente puede reclamarle. Mientras no lo configure, estas
// funciones devuelven null o una lista vacía y el schema sale igual que hoy.

const { monedaIso } = require('./moneda.cjs');
const { ajustesDeEnvio } = require('./envio.cjs');

// --- El país ---
//
// Las dos políticas lo necesitan: Google pregunta "¿a dónde envías?" y "¿desde qué país se
// devuelve?", y sin respuesta no admite ninguna de las dos. El código es ISO 3166-1 alfa-2, dos
// letras, "DO" para República Dominicana.
//
// NO se adivina a partir de la moneda. DOP solo se usa aquí, es cierto, pero USD lo usan Estados
// Unidos, Ecuador, Panamá y El Salvador, y el mapa que acertara con esta tienda fallaría con la
// siguiente. Es el mismo error que tenía 'DOP' escrito a mano en la ficha de producto.
//
// Sale de Ajustes, y si no, de una variable de entorno, por lo mismo que MONEDA_ISO: una copia
// de esta tienda vendida a otro cliente no puede llevar el país del primero escrito dentro.
const PAIS = /^[A-Z]{2}$/;

function paisIso(settings, env = process.env) {
  const puesto = String((((settings || {}).negocio) || {}).pais || '').trim().toUpperCase();
  if (PAIS.test(puesto)) return puesto;
  const delEntorno = String(((env || {}).PAIS_ISO) || '').trim().toUpperCase();
  return PAIS.test(delEntorno) ? delEntorno : '';
}

// --- Devoluciones ---

const MAX_DIAS_DEVOLUCION = 365;
// Quién paga el envío de vuelta, y dónde se devuelve. Los valores son los que se guardan en los
// ajustes; la traducción a schema.org está más abajo y no sale de aquí.
const QUIEN_PAGA = ['tienda', 'cliente'];
const DONDE_DEVOLVER = ['tienda', 'correo'];

const entero = (n, max) => {
  const v = Math.floor(Number(n));
  return Number.isFinite(v) && v > 0 ? Math.min(v, max) : 0;
};

// Lo guardado, limpio. `configurado` es la diferencia entre "el dueño dijo que no acepta
// devoluciones" y "el dueño todavía no ha contestado": lo primero se publica —es una política
// legítima y Google la admite—, lo segundo se calla.
function ajustesDeDevolucion(settings) {
  const d = ((settings || {}).devoluciones) || {};
  return {
    configurado: d.configurado === true,
    acepta: d.acepta === true,
    dias: entero(d.dias, MAX_DIAS_DEVOLUCION),
    quienPaga: QUIEN_PAGA.includes(d.quienPaga) ? d.quienPaga : 'cliente',
    donde: DONDE_DEVOLVER.includes(d.donde) ? d.donde : 'tienda',
  };
}

const CATEGORIA = {
  no: 'https://schema.org/MerchantReturnNotPermitted',
  dias: 'https://schema.org/MerchantReturnFiniteReturnWindow',
};
const METODO = {
  tienda: 'https://schema.org/ReturnInStore',
  correo: 'https://schema.org/ReturnByMail',
};
const COSTO = {
  tienda: 'https://schema.org/FreeReturn',
  cliente: 'https://schema.org/ReturnShippingFees',
};

// La política de devolución, o null si no hay nada que decir todavía.
function devolucionSchema(settings, env = process.env) {
  const d = ajustesDeDevolucion(settings);
  if (!d.configurado) return null;
  const pais = paisIso(settings, env);
  if (!pais) return null;

  // "No acepto devoluciones" es una respuesta completa y se declara tal cual. Lo que no se
  // puede es decir que se aceptan y no decir en cuántos días: eso es una ventana sin cerrar.
  if (!d.acepta) {
    return { '@type': 'MerchantReturnPolicy', applicableCountry: pais, returnPolicyCategory: CATEGORIA.no };
  }
  if (!d.dias) return null;

  return {
    '@type': 'MerchantReturnPolicy',
    applicableCountry: pais,
    returnPolicyCategory: CATEGORIA.dias,
    merchantReturnDays: d.dias,
    returnMethod: METODO[d.donde],
    returnFees: COSTO[d.quienPaga],
  };
}

// --- Envío ---
//
// Las zonas ya existen: el dueño las escribe en Ajustes → Entrega y el checkout le cobra al
// cliente el precio de la que elija. Aquí se publican esas MISMAS zonas y esos mismos precios,
// no unos nuevos. Si alguna vez dijeran cosas distintas, el problema sería que el cliente ve un
// precio en Google y paga otro al final, que es justo lo que Google penaliza.
//
// El retiro en tienda NO se declara: no es un envío de coste cero, es no enviar. Meterlo como
// una zona gratis haría creer que llevamos el producto gratis a cualquier parte.
const MAX_ZONAS_PUBLICADAS = 20;

// Los días hábiles de entrega, si el dueño los puso. Son dos campos aparte de las zonas porque
// el plazo suele ser el mismo para todas y pedirlo zona por zona sería trabajo para nada.
function plazoDeEntrega(cfg) {
  const min = entero(cfg.diasMin, 90);
  const max = entero(cfg.diasMax, 90);
  if (!min && !max) return null;
  const desde = min || max;
  const hasta = Math.max(desde, max || min);
  return {
    '@type': 'ShippingDeliveryTime',
    transitTime: { '@type': 'QuantitativeValue', minValue: desde, maxValue: hasta, unitCode: 'DAY' },
  };
}

function envioSchema(settings, env = process.env) {
  const cfg = ajustesDeEnvio(settings);
  // Con el interruptor apagado la entrega se coordina por WhatsApp y no hay precio que
  // declarar. "Lo hablamos por chat" no se puede escribir en schema.org, y está bien: es la
  // verdad de esta tienda hoy.
  if (!cfg.activo || !cfg.zonas.length) return [];
  const pais = paisIso(settings, env);
  const moneda = monedaIso((settings || {}).currency, env);
  if (!pais || !moneda) return [];

  const plazo = plazoDeEntrega((settings || {}).envio || {});

  return cfg.zonas.slice(0, MAX_ZONAS_PUBLICADAS).filter((z) => z.nombre).map((z) => ({
    '@type': 'OfferShippingDetails',
    shippingRate: { '@type': 'MonetaryAmount', value: z.precio, currency: moneda },
    shippingDestination: {
      '@type': 'DefinedRegion',
      addressCountry: pais,
      // El nombre que escribió el dueño: "Santo Domingo", "Santiago". Son divisiones de primer
      // nivel del país, que es lo que addressRegion espera.
      addressRegion: z.nombre,
    },
    ...(plazo ? { deliveryTime: plazo } : {}),
  }));
}

module.exports = {
  paisIso, ajustesDeDevolucion, devolucionSchema, envioSchema, plazoDeEntrega,
  MAX_DIAS_DEVOLUCION, MAX_ZONAS_PUBLICADAS, QUIEN_PAGA, DONDE_DEVOLVER,
};
