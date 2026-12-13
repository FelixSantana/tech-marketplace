// Los nombres de las claves de Redis, todos en un sitio.
//
// Estaban escritos a mano en quince archivos: 'synaptic_catalog' aquí, 'synaptic_orders' allá.
// Eso tenía dos problemas. El tonto: para saber qué guarda esta tienda había que buscar por
// todo el repositorio. El que importa: el nombre de UNA tienda metido dentro del código de la
// plantilla, de modo que una copia vendida a otro cliente seguía guardando sus pedidos bajo el
// nombre de la primera.
//
// El prefijo se puede cambiar con la variable de entorno TIENDA_PREFIJO, y por defecto sigue
// siendo 'synaptic_'. El valor por defecto NO es un detalle: las claves que ya existen en el
// Redis de Synaptic se llaman así, y cambiar el nombre no mueve los datos —los deja huérfanos,
// con la tienda arrancando vacía y el catálogo entero todavía ahí, guardado bajo un nombre que
// ya nadie lee—. Así que una tienda que ya está funcionando no toca esto nunca; es para la
// siguiente, que empieza vacía y elige su prefijo antes del primer pedido.
//
// Cada tienda tiene además su propio Redis, así que el prefijo no está separando a dos clientes
// dentro de la misma base: lo que hace es que el código no lleve escrito el nombre de ninguno.

const POR_DEFECTO = 'synaptic_';

// Letras, dígitos y guion bajo, que es lo que se puede leer sin dudar en el panel de Redis. Un
// prefijo con espacios o con dos puntos convertiría la clave en otra cosa —`a:b` ya significa
// algo en casi cualquier convención de Redis— y un prefijo vacío mezclaría las claves de la
// tienda con cualquier otra cosa que viva en esa base. Si el valor no sirve, se usa el de por
// defecto: arrancar con el prefijo equivocado es peor que arrancar con el de siempre.
const VALIDO = /^[a-z0-9_]{1,24}$/i;

function prefijoValido(valor) {
  const v = String(valor == null ? '' : valor).trim();
  return VALIDO.test(v) ? v : '';
}

function prefijoDe(env) {
  return prefijoValido((env || {}).TIENDA_PREFIJO) || POR_DEFECTO;
}

const PREFIJO = prefijoDe(process.env);
const clave = (nombre) => `${PREFIJO}${nombre}`;

module.exports = {
  POR_DEFECTO,
  PREFIJO,
  prefijoValido,
  prefijoDe,
  clave,

  // Lo que la tienda guarda. Un sitio donde mirar qué hay dentro de este Redis.
  AUTH_KEY: clave('admin'),
  CATALOG_KEY: clave('catalog'),
  BACKUP_KEY: clave('catalog_bak'),
  ORDERS_KEY: clave('orders'),
  RESERVED_KEY: clave('reservas'),
  COTIZACIONES_KEY: clave('cotizaciones'),
  CLIENTES_KEY: clave('clientes'),
  FACTURAS_KEY: clave('facturas'),
  METRICAS_KEY: clave('metricas'),
  // La tasa del dólar del Banco Central, con la fecha del dato y la de la última consulta.
  TASA_KEY: clave('tasa_dolar'),
  SUBS_KEY: clave('push_subs'),

  // Y las que se escriben con algo pegado detrás: la IP, la ventana de tiempo. Son contadores
  // que caducan solos, no datos de la tienda.
  claveDeIntentos: (ip) => clave(`login_rate:${ip}`),
  claveDePedidos: (ip, ventana) => clave(`order_rate:${ip}:${ventana}`),
  claveDeEventos: (ip, ventana) => clave(`evento_rate:${ip}:${ventana}`),
};
