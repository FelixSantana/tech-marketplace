// Traer un producto desde la página de un suplidor, a partir de su URL.
//
// Aquí está SOLO lo que se puede comprobar sin red: qué suplidores se admiten, de dónde sale el
// dato de cada uno, cómo se calcula el precio de venta y qué direcciones no se pueden pedir. La
// parte que descarga vive en api/_handlers/importar-handler.cjs.
//
// NO GUARDA NADA. Devuelve un borrador que rellena el formulario de "Agregar"; el producto entra
// al catálogo cuando el dueño pulsa Guardar, igual que si lo hubiera escrito. Un importador que
// publica solo es un importador que publica solo sus errores.

const { limpiarSuplidores } = require('./suplidores.cjs');
const { aPesos } = require('./tasa.cjs');

// --- Los suplidores que vienen en el código ---
//
// Estos son los que necesitan algo que no se puede escribir en un formulario: un patrón para
// sacar el precio del HTML, o una regla propia para el slug. El dueño puede añadir los suyos
// desde Ajustes, pero solo si son WooCommerce (ver tablaDeSuplidores y suplidores.cjs).
//
// Cada uno dice además EN QUÉ MONEDA cotiza. No se adivina: una página que enseña "$7,231.25"
// junto a un selector de USD/DOP/EUR no dice cuál está activa, y confundir las dos es publicar
// una laptop a sesenta veces su precio.
const SUPLIDORES = {
  // Publica la API de WooCommerce, abierta y sin llave. Es el camino bueno: los datos llegan ya
  // tipados —precio, moneda, SKU, fotos, garantía— y no dependen de cómo esté maquetada la
  // página. Su HTML, de hecho, está detrás de Cloudflare y responde 403 a cualquier petición
  // automática; da igual, porque por aquí no hace falta tocarlo.
  'dataimport.com': {
    nombre: 'Data Import',
    estrategia: 'woocommerce',
    moneda: 'DOP',
    slugDesde: (ruta) => { const m = ruta.match(/\/tienda\/([^/]+)\/?$/); return m ? m[1] : ''; },
    api: (slug, host) => `https://${host}/wp-json/wc/store/v1/products?slug=${encodeURIComponent(slug)}`,
  },
  // No tiene API ni datos de producto estructurados: su único bloque JSON-LD dice el nombre de
  // la empresa y nada más. El precio sí es público y viene en el HTML que entrega el servidor,
  // así que basta una petición normal, sin navegador.
  //
  // El precio se saca con un PATRÓN SOBRE EL HTML, y eso es frágil a propósito reconocido: el
  // día que rediseñen la página, deja de encontrarlo. Por eso el que lo use tiene que tratar el
  // "no lo encontré" como un resultado normal y nunca rellenar un cero. Ver precioPorPatron.
  'tienda.omega.com.do': {
    nombre: 'Omega Tech',
    estrategia: 'html',
    moneda: 'DOP',
    // El título de OpenGraph llega como "OMEGA TECH S.A. - Samsung - GAMING MONITOR 24" CURVO".
    // Lo primero sobra en el catálogo de otra tienda.
    quitarDelNombre: /^\s*OMEGA TECH S\.A\.\s*-\s*/i,
    // <div Class="price mb-sm"><div class="amount">$7,231.25</div>
    // La C mayúscula de "Class" es de ellos; por eso el patrón no distingue mayúsculas.
    precio: /class=["'][^"']*\bprice\b[^"']*["'][\s\S]{0,400}?class=["'][^"']*\bamount\b[^"']*["'][^>]*>\s*\$?\s*([\d.,]+)/i,
  },
  // Odoo, no WooCommerce: no hay Store API que valga, así que va por HTML como Omega.
  //
  // DOS COSAS QUE SE PUEDEN PAGAR CARAS AQUÍ:
  //
  // 1. COTIZA EN DÓLARES. Su catálogo va de 85 a 940 con el símbolo `$`; en pesos serían
  //    laptops a RD$940. El costo hay que convertirlo antes de ponerle margen, y de eso se
  //    encarga la tasa del Banco Central (api/_lib/tasa.cjs). Sin tasa no se propone precio.
  //
  // 2. LA COMA ES EL DECIMAL. Escriben «85,00» y «940,00». Leído con la regla de siempre
  //    —quitar las comas de los miles— 85,00 se convierte en 8.500, cien veces el costo. Por
  //    eso declara `decimal`.
  //
  // El precio se ancla a `product-price`, que es el bloque del precio vigente: la página trae
  // ocho `oe_currency_value`, y entre ellos está el precio tachado de antes de la oferta.
  // Comprobado contra cinco productos suyos.
  'laptopsupplyusa.com': {
    nombre: 'Laptop Supply USA',
    estrategia: 'html',
    moneda: 'USD',
    decimal: ',',
    precio: /class=["'][^"']*\bproduct-price\b[^"']*["'][\s\S]{0,300}?\boe_currency_value\b[^>]*>\s*\$?\s*([\d.,]+)/i,
  },
};

// En qué moneda vende ESTA tienda. Hoy todas las que corren sobre este código venden en pesos
// dominicanos; se deja leído de los ajustes para que el día que una venda en otra no haya que
// buscar la suposición escondida en medio de una cuenta.
const MONEDA_LOCAL_POR_DEFECTO = 'DOP';
const monedaLocal = (settings) => {
  const m = String((settings && settings.monedaBase) || '').trim().toUpperCase();
  return /^[A-Z]{3}$/.test(m) ? m : MONEDA_LOCAL_POR_DEFECTO;
};

// Lo que la tienda aplica encima del costo. Vive en los ajustes; esto es solo el punto de
// partida de una tienda que todavía no lo tocó.
const AJUSTES_POR_DEFECTO = { margen: 40, redondeo: 50 };
const MAX_MARGEN = 500;
const MAX_FOTOS = 3;

const limpio = (v, max) => String(v == null ? '' : v).trim().slice(0, max);
const numero = (v) => { const n = Number(v); return Number.isFinite(n) && n >= 0 ? n : 0; };

// --- Entidades y etiquetas ---
//
// Las descripciones llegan en HTML y los nombres con entidades: 22&#8243; es 22″. Meterlas tal
// cual en el catálogo imprime la entidad cruda en la ficha y en el PDF de la cotización.
const ENTIDADES = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', ndash: '–', mdash: '—', hellip: '…' };
function decodificar(texto) {
  return String(texto || '')
    .replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCodePoint(parseInt(h, 16)))
    .replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(Number(d)))
    .replace(/&([a-z]+);/gi, (m, n) => (ENTIDADES[n.toLowerCase()] !== undefined ? ENTIDADES[n.toLowerCase()] : m));
}
// Restos de atributos sueltos en medio del texto.
//
// No es paranoia: la descripción corta de un monitor en Data Import está guardada, en su propia
// base, como `data-start="501&#8243;&gt;ta-end="588&#8243;&gt;Monitor Dahua…`. Alguien pegó
// markup roto en su panel y ahí se quedó. Al descifrar las entidades eso sale a la ficha tal
// cual, así que se limpia después de descifrar, cuando ya se ve lo que es.
//
// Son dos barridos, y el orden importa.
//
// El primero se queda con cualquier `palabra="algo>`, sea cual sea el nombre. Lo que lo hace
// seguro es exigir el `>` final: eso solo pasa en markup roto. Hace falta genérico porque en el
// caso real las comillas no cierran —el valor acaba en `″`, no en `"`— y entonces el siguiente
// atributo queda descabezado (`ta-end="588″>`), con un nombre que ninguna lista puede prever.
//
// El segundo sí va con nombres conocidos, para los restos bien formados que no llevan `>`.
// Ahí la lista cerrada es necesaria: quitar cualquier `palabra="algo"` se comería texto
// legítimo de un producto.
const ATRIBUTOS_ROTOS = /\b[a-z][a-z0-9-]*\s*=\s*["'][^"'>]*["']?\s*>/gi;
const ATRIBUTOS_HUERFANOS = /\b(?:data-[a-z-]+|class|style|id|dir|lang|role|aria-[a-z-]+)\s*=\s*["'][^"']*["']/gi;

// Se quitan primero los bloques que no son texto visible, porque si se borran solo las etiquetas
// el contenido de un <script> acabaría dentro de la descripción del producto.
function textoDeHtml(html) {
  return decodificar(
    String(html || '')
      .replace(/<(script|style)[\s\S]*?<\/\1>/gi, ' ')
      .replace(/<\/(p|div|li|br|tr|h\d)>/gi, '\n')
      .replace(/<[^>]*>/g, ' '),
  )
    .replace(ATRIBUTOS_ROTOS, ' ')
    .replace(ATRIBUTOS_HUERFANOS, ' ')
    // Lo que deje el barrido: un nombre suelto con su `=`, o un `>` al empezar una línea.
    .replace(/\b[a-z-]+=\s*(?=[\s>]|$)/gi, ' ')
    .replace(/(^|\n)\s*>+\s*/g, '$1')
    .replace(/[ \t]+/g, ' ').replace(/\s*\n\s*/g, '\n').trim();
}

// --- La tabla de suplidores de esta tienda ---
//
// Los de arriba (código) más los que el dueño añadió en Ajustes. Los del código GANAN: si
// alguien escribe "dataimport.com" en su lista, se sigue usando la entrada de aquí, con su
// slugDesde y su moneda ya comprobadas a mano, y no la que vino de unos datos guardados.
//
// Se limpia AL LEER, en cada importación, porque el servidor no sanea `settings` al guardar
// (ver api/_lib/catalog-logic.cjs): lo que hay en el blob pudo escribirlo cualquiera que tuviera
// el token, en cualquier forma. Un host que no pase limpiarSuplidores no llega hasta aquí.
function tablaDeSuplidores(extra) {
  if (!extra || (Array.isArray(extra) && !extra.length)) return SUPLIDORES;
  const tabla = {};
  for (const s of limpiarSuplidores(extra)) {
    // Sin slugDesde ni api: los valores por defecto sirven para /producto/x/, /product/x/ y
    // /tienda/x/, que es como lo tiene montado prácticamente toda tienda WooCommerce.
    tabla[s.host] = { nombre: s.nombre, estrategia: 'woocommerce', moneda: s.moneda, deAjustes: true };
  }
  return { ...tabla, ...SUPLIDORES };
}

// --- Qué suplidor es, y qué hay que pedirle ---
function suplidorDe(url, extra) {
  let u;
  try { u = new URL(String(url || '')); } catch { return null; }
  // Solo https. Un http: viaja en claro y además abre la puerta a redirecciones a sitios raros.
  if (u.protocol !== 'https:') return null;
  const host = u.hostname.toLowerCase().replace(/^www\./, '');
  const cfg = tablaDeSuplidores(extra)[host];
  // La parte de despues del `?` viaja tambien. Antes se tiraba, y por eso una direccion como
  // /producto/?sku=60095 —que es la que da el buscador de Data Import— llegaba aqui convertida
  // en /producto/ a secas: sin slug que sacar y sin el unico dato que la identificaba.
  return cfg ? { host, ruta: u.pathname, consulta: u.searchParams, cfg } : null;
}

// Cómo se saca el slug de una dirección de WooCommerce cuando el suplidor no dice otra cosa: el
// último trozo del camino. Sirve para /producto/x/, /product/x/ y /tienda/x/, que es como lo
// tiene montado prácticamente todo el mundo. Un suplidor solo necesita su propia regla si su
// camino no termina en el slug.
const slugPorDefecto = (ruta) => {
  const trozos = String(ruta || '').split('/').filter(Boolean);
  return trozos.length ? decodeURIComponent(trozos[trozos.length - 1]) : '';
};

// La dirección de la API de la tienda, que en WooCommerce es siempre la misma y es pública.
const apiPorDefecto = (slug, host) => `https://${host}/wp-json/wc/store/v1/products?slug=${encodeURIComponent(slug)}`;

// El SKU como segunda forma de nombrar un producto.
//
// No todas las direcciones de una tienda WooCommerce llevan el slug. La de Data Import que
// pegó el dueño es `/producto/?sku=60095`: el camino no dice nada y el producto va en la
// consulta. Es la direccion que dan su buscador y su catalogo interno, asi que es la que
// cualquiera tiene a mano cuando esta comprando.
//
// La Store API filtra por `sku` igual que por `slug`, devuelve lo mismo —una lista con el
// producto dentro— y el resto del camino no nota la diferencia. Comprobado contra la API de
// Data Import con el 60095 del dueño: contesta 200 con la laptop ASUS TUF A16.
const SKU_MAX = 64;
const skuPorDefecto = (consulta) => {
  const v = consulta && typeof consulta.get === 'function' ? consulta.get('sku') : '';
  // Lo que se admite como SKU: letras, cifras, guiones y puntos. Va dentro de una direccion
  // que esta funcion construye, asi que no se deja pasar nada que pueda torcerla.
  const limpio = String(v == null ? '' : v).trim().slice(0, SKU_MAX);
  return /^[A-Za-z0-9._-]+$/.test(limpio) ? limpio : '';
};

const apiPorSkuPorDefecto = (sku, host) => `https://${host}/wp-json/wc/store/v1/products?sku=${encodeURIComponent(sku)}`;

// La dirección que hay que descargar: para WooCommerce no es la página, es su API.
//
// Para añadir un suplidor nuevo basta una entrada en SUPLIDORES. Si usa WooCommerce —y lo usa
// media República Dominicana— con el nombre, 'woocommerce' y la moneda ya anda: el slug y la
// API salen de los valores por defecto de aquí arriba. Lo que NO se puede saltar es comprobar a
// mano, con una dirección de verdad de ese suplidor, que la API contesta y que el precio que
// devuelve es el que se ve en la página; y la moneda nunca se adivina.
//
// `extra` son los suplidores de Ajustes (api/_lib/suplidores.cjs). Van aparte y no se guardan
// en ningún sitio de aquí: cada llamada los vuelve a limpiar.
function destinoDe(url, extra) {
  const s = suplidorDe(url, extra);
  if (!s) return null;
  if (s.cfg.estrategia !== 'woocommerce') return { url: `https://${s.host}${s.ruta}`, cfg: s.cfg, tipo: 'html' };
  // El slug manda: es la direccion canonica del producto. El SKU es el plan B, para las
  // direcciones que no lo llevan en el camino.
  const slug = (s.cfg.slugDesde || slugPorDefecto)(s.ruta);
  if (slug) return { url: (s.cfg.api || apiPorDefecto)(slug, s.host), cfg: s.cfg, tipo: 'json' };
  const sku = (s.cfg.skuDesde || skuPorDefecto)(s.consulta);
  if (sku) return { url: (s.cfg.apiPorSku || apiPorSkuPorDefecto)(sku, s.host), cfg: s.cfg, tipo: 'json' };
  return null;
}

// Por que falla una direccion que no se puede importar: no es lo mismo no conocer la tienda
// que no entender el enlace.
//
// Las dos cosas devolvian null en destinoDe y el panel soltaba el mismo aviso para las dos.
// Pegando una direccion de Data Import —que SI es un suplidor admitido— el dueño leia que Data
// Import no estaba admitido, con la lista de los tres suplidores que ya tenia delante. Un
// mensaje que contradice lo que la pantalla acaba de decir no se interpreta como un error de
// enlace: se interpreta como que el programa esta roto.
const motivoDeRechazo = (url, extra) => {
  if (destinoDe(url, extra)) return '';
  return suplidorDe(url, extra) ? 'ENLACE_NO_RECONOCIDO' : 'SUPLIDOR_NO_ADMITIDO';
};

// --- Qué significa que el suplidor conteste mal ---
//
// Un 403 y un 429 NO son el mismo problema y no se arreglan igual, y meterlos en el mismo saco
// fue un error que costó caro: Data Import puso una protección anti-bots (Imunify360) que
// responde 403 a cualquier cliente que no esté en su lista, y el panel decía "prueba de nuevo
// en un rato". Esperar no lo cura nunca. El 429 sí: ahí sí es "vas muy rápido".
//
// El 403 solo lo levanta el suplidor autorizándonos. Lo que NO se hace es disfrazar la petición
// de navegador para colarse: ver el User-Agent en importar-handler.cjs. Si una tienda no quiere
// que la lean así, se le pide permiso; no se le engaña.
const FALLA_POR_ESTADO = { 401: 'SUPLIDOR_NIEGA', 403: 'SUPLIDOR_NIEGA', 429: 'SUPLIDOR_SATURADO' };
const fallaDeEstado = (status) => FALLA_POR_ESTADO[Number(status)] || 'RESPUESTA_INVALIDA';

// --- Direcciones que no se pueden pedir ---
//
// Se comprueba la IP, no el nombre: un nombre de la lista puede resolver a una dirección interna
// (y volver a resolverla en cada redirección es justo lo que se olvida). 169.254.169.254 es la
// de metadatos de la nube, que es lo que se busca en un ataque de este tipo.
//
// SOBRE IPv6. La version de antes miraba cuatro prefijos escritos a mano y despues partia la
// direccion por los puntos; cualquier cosa que no quedara en cuatro trozos se daba por privada.
// Cerrar por si acaso ante lo que no se entiende esta bien, pero una direccion IPv6 normal no
// tiene puntos, asi que TODA IPv6 publica caia ahi dentro. Y eso no era teorico: dataimport.com
// esta detras de Cloudflare y publica 2606:4700:3108::ac42:291f, de modo que el importador
// nunca pudo leer de Data Import desde el servidor. Lo que lo tapaba es que los otros dos
// suplidores no tienen IPv6, asi que ellos si funcionaban y el fallo parecia cosa del enlace.
//
// Ahora la IPv6 se entiende de verdad. Lo que sigue cerrado: ::, ::1, fe80::/10 (enlace local),
// fc00::/7 (local unica), ff00::/8 (multidifusion), 100::/64 (descarte), 2001::/23 —donde vive
// Teredo— y 2001:db8::/32, la de documentacion. Y lo importante: las formas que ESCONDEN una IPv4
// dentro de una IPv6 —::ffff:a.b.c.d, ::a.b.c.d, 64:ff9b:: de NAT64 y 2002:: de 6to4— se
// desenvuelven y se juzgan con las reglas de IPv4, porque 2002:7f00:1:: es 127.0.0.1 con otro
// traje y ::ffff:a9fe:a9fe es la direccion de metadatos de la nube.
const GRUPOS_IPV6 = 8;

// La direccion partida en sus ocho grupos de 16 bits, o null si no se entiende.
function gruposDeIpv6(texto) {
  let s = String(texto).trim().toLowerCase().replace(/^\[/, '').replace(/\]$/, '').replace(/%[^:]*$/, '');
  if (!s.includes(':')) return null;
  // Una cola escrita como IPv4 (::ffff:172.66.42.225) ocupa los dos ultimos grupos.
  const cola = s.match(/(?:^|:)((?:\d{1,3}\.){3}\d{1,3})$/);
  if (cola) {
    const o = cola[1].split('.').map(Number);
    if (o.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) return null;
    s = s.slice(0, s.length - cola[1].length)
      + `${(((o[0] << 8) | o[1]) >>> 0).toString(16)}:${(((o[2] << 8) | o[3]) >>> 0).toString(16)}`;
  }
  const lados = s.split('::');
  if (lados.length > 2) return null;
  const partir = (x) => (x ? x.split(':') : []);
  const izq = partir(lados[0]);
  const der = lados.length === 2 ? partir(lados[1]) : [];
  const relleno = lados.length === 2 ? GRUPOS_IPV6 - izq.length - der.length : 0;
  if (relleno < 0) return null;
  const todos = [...izq, ...Array(relleno).fill('0'), ...der];
  if (todos.length !== GRUPOS_IPV6) return null;
  const nums = todos.map((g) => (/^[0-9a-f]{1,4}$/.test(g) ? parseInt(g, 16) : -1));
  return nums.some((n) => n < 0) ? null : nums;
}

// La IPv4 que una IPv6 lleva dentro, si la lleva. Se juzga por las reglas de IPv4.
const comoV4 = (alto, bajo) => `${alto >> 8}.${alto & 255}.${bajo >> 8}.${bajo & 255}`;
function v4Dentro(g) {
  const ceros = (desde, hasta) => g.slice(desde, hasta).every((x) => x === 0);
  if (ceros(0, 5) && g[5] === 0xffff) return comoV4(g[6], g[7]);                      // ::ffff:a.b.c.d
  // En NAT64 los dos primeros grupos NO son cero: son el 64:ff9b que da nombre al prefijo.
  if (g[0] === 0x64 && g[1] === 0xff9b && ceros(2, 6)) return comoV4(g[6], g[7]);     // 64:ff9b::/96
  if (g[0] === 0x2002) return comoV4(g[1], g[2]);                                     // 6to4
  if (ceros(0, 6) && (g[6] || g[7])) return comoV4(g[6], g[7]);                       // ::a.b.c.d
  return '';
}

function ipv6Privada(g) {
  const [a, b] = g;
  if (g.every((n) => n === 0)) return true;                              // ::
  if ((a & 0xffc0) === 0xfe80) return true;                              // fe80::/10 enlace local
  if ((a & 0xfe00) === 0xfc00) return true;                              // fc00::/7 local unica
  if ((a & 0xff00) === 0xff00) return true;                              // ff00::/8 multidifusion
  if (a === 0x0100 && b === 0 && g[2] === 0 && g[3] === 0) return true;  // 100::/64 descarte
  if (a === 0x2001 && b < 0x0200) return true;                           // 2001::/23, Teredo dentro
  if (a === 0x2001 && b === 0x0db8) return true;                         // 2001:db8::/32 documentacion
  return false;
}

function v4Privada(texto) {
  const p = String(texto).split('.').map(Number);
  if (p.length !== 4 || p.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) return true;
  const [a, b] = p;
  return a === 0 || a === 10 || a === 127 || (a === 169 && b === 254)
    || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168)
    || (a === 100 && b >= 64 && b <= 127) || a >= 224;
}

function esDireccionPrivada(ip) {
  const s = String(ip == null ? '' : ip).trim().toLowerCase();
  if (!s) return true;
  if (!s.includes(':')) return v4Privada(s);
  const g = gruposDeIpv6(s);
  // Lo que no se entiende se cierra. Eso no cambia: lo que cambia es que ahora se entienden
  // las IPv6, en vez de caer todas en este saco.
  if (!g) return true;
  const dentro = v4Dentro(g);
  return dentro ? v4Privada(dentro) : ipv6Privada(g);
}

// --- El precio ---
//
// El costo del suplidor YA LLEVA EL ITBIS dentro, igual que los precios de este catálogo. Por
// eso aquí no hay ni una cuenta de impuestos: se aplica el margen a un precio con impuesto y
// sale un precio con impuesto. El desglose lo hace después la cotización o la factura, que es
// donde toca (ver src/lib/cotizacion.js).
//
// Se redondea HACIA ARRIBA. Hacia abajo se vende por debajo del margen que se pidió, y 7,910
// en una vitrina se lee peor que 7,950.
function precioDeVenta(costo, ajustes) {
  const c = numero(costo);
  if (c <= 0) return 0;
  const a = ajustesDeImportacion(ajustes);
  const bruto = c * (1 + a.margen / 100);
  if (a.redondeo <= 0) return Math.round(bruto * 100) / 100;
  // En céntimos para que 7909.999999 no suba un escalón de más por el redondeo binario.
  return Math.ceil(Math.round(bruto * 100) / (a.redondeo * 100)) * a.redondeo;
}

// --- Del costo del suplidor al costo en la moneda de la tienda ---
//
// Esta función existe porque la primera versión no la tenía, y eso era una bomba: un suplidor
// en dólares con un costo de 85 y un margen del 40% proponía «RD$150». El costo de verdad son
// unos RD$5.300. Sale un número con pinta de número, y nadie lo mira dos veces.
//
// Las reglas, en orden:
//   · Misma moneda que la tienda: no se toca nada.
//   · Dólares a pesos: se usa la tasa de VENTA del Banco Central, que es la que se paga al
//     comprar los dólares con los que se le paga al suplidor.
//   · Cualquier otra pareja —euros, o una tienda que no venda en pesos—: NO se convierte y NO
//     se propone precio. El Banco Central publica el dólar y nada más; inventarse un cambio
//     cruzado para que salga un número es justo lo que no se puede hacer.
function costoEnMonedaLocal(costo, monedaOrigen, settings, tasa) {
  const local = monedaLocal(settings);
  const origen = String(monedaOrigen || '').trim().toUpperCase() || local;
  if (origen === local) return { monto: numero(costo), convertido: false, aviso: '' };
  if (origen === 'USD' && local === 'DOP') {
    const monto = aPesos(costo, tasa);
    return monto > 0
      ? { monto, convertido: true, aviso: tasa && tasa.vieja ? 'TASA_VIEJA' : '' }
      : { monto: 0, convertido: false, aviso: 'SIN_TASA' };
  }
  return { monto: 0, convertido: false, aviso: 'MONEDA_SIN_CAMBIO' };
}

// Lo que se le cuelga al borrador para que el panel pueda enseñar la cuenta entera en vez de
// una cifra sola: cuánto cuesta allá, a cómo se cambió, cuánto cuesta aquí y qué se pide.
function cifrasDeImportacion(costo, moneda, settings, tasa) {
  const conv = costoEnMonedaLocal(costo, moneda, settings, tasa);
  return {
    costoLocal: conv.monto,
    monedaLocal: monedaLocal(settings),
    convertido: conv.convertido,
    tasa: conv.convertido && tasa ? { venta: tasa.venta, fecha: tasa.fecha, fuente: tasa.fuente, dias: tasa.dias } : null,
    precioSugerido: conv.monto > 0 ? precioDeVenta(conv.monto, settings) : 0,
    aviso: conv.aviso,
  };
}

function ajustesDeImportacion(settings) {
  const i = (settings && (settings.importacion || settings)) || {};
  const margen = Number(i.margen);
  const redondeo = Number(i.redondeo);
  return {
    margen: Number.isFinite(margen) && margen >= 0 && margen <= MAX_MARGEN ? margen : AJUSTES_POR_DEFECTO.margen,
    redondeo: Number.isFinite(redondeo) && redondeo >= 0 && redondeo <= 1000 ? redondeo : AJUSTES_POR_DEFECTO.redondeo,
  };
}

// --- De WooCommerce a un borrador ---
//
// El precio llega en la unidad menor: "830000" con currency_minor_unit 2 son 8,300.00, no
// ochocientos treinta mil. Equivocarse en ese factor de 100 es el error que publica una laptop
// a precio de cargador, así que el divisor se lee del propio dato y nunca se da por supuesto.
function desdeWoo(datos, cfg, ajustes, tasa) {
  const lista = Array.isArray(datos) ? datos : (datos ? [datos] : []);
  const p = lista[0];
  if (!p) return null;

  const menor = Number(p.prices && p.prices.currency_minor_unit);
  const divisor = Number.isInteger(menor) && menor >= 0 && menor <= 6 ? 10 ** menor : 100;
  const crudo = Number(p.prices && (p.prices.price != null ? p.prices.price : p.prices.regular_price));
  const costo = Number.isFinite(crudo) ? Math.round((crudo / divisor) * 100) / 100 : 0;
  const moneda = limpio(p.prices && p.prices.currency_code, 8).toUpperCase() || cfg.moneda;

  // La garantía viaja como un atributo cualquiera, y es la única de las dos tiendas que la da.
  const garantia = ((p.attributes || []).find((a) => /garant/i.test(String(a && a.name || ''))) || {});
  const cifras = cifrasDeImportacion(costo, moneda, ajustes, tasa);
  const avisos = [];
  if (!costo) avisos.push('SIN_PRECIO');
  if (moneda !== cfg.moneda) avisos.push('MONEDA_DISTINTA');
  if (costo && cifras.aviso) avisos.push(cifras.aviso);

  return {
    nombre: decodificar(limpio(p.name, 160)),
    // La descripción LARGA primero. La corta es un reclamo que muchos suplidores dejan vacío o
    // a medio hacer —la del monitor Dahua está rota en su propia base—, mientras que la larga
    // es el texto de verdad del producto. Y como de todas formas hay que reescribirla antes de
    // publicarla, más material de partida es mejor que menos.
    descripcion: (textoDeHtml(p.description) || textoDeHtml(p.short_description)).slice(0, 2000),
    costo,
    moneda,
    // El costo tal cual lo cotiza el suplidor, y al lado el mismo costo en la moneda en que se
    // vende aquí. Las dos cifras viajan juntas a propósito: el panel enseña la cuenta entera.
    costoLocal: cifras.costoLocal,
    monedaLocal: cifras.monedaLocal,
    tasa: cifras.tasa,
    precioSugerido: cifras.precioSugerido,
    sku: limpio(p.sku, 60),
    garantia: limpio(((garantia.terms || [])[0] || {}).name, 60),
    categoriaOrigen: limpio(((p.categories || [])[0] || {}).name, 60),
    // El stock es el DEL SUPLIDOR, no el de esta tienda. Sirve para saber si se puede ofrecer
    // por encargo, no para rellenar el almacén propio.
    disponibleEnSuplidor: p.is_in_stock === true,
    fotos: (p.images || []).map((i) => limpio(i && i.src, 500)).filter((s) => /^https:\/\//.test(s)).slice(0, MAX_FOTOS),
    avisos,
  };
}

// --- De una página HTML a un borrador ---
//
// Nombre, descripción y foto salen de OpenGraph, que es lo que cualquier tienda pone para que
// WhatsApp enseñe la vista previa: está casi siempre y no depende del diseño. El precio no viene
// ahí nunca, y por eso es lo único que se saca con un patrón sobre el HTML.
function metaOpenGraph(html, propiedad) {
  const re = new RegExp(`<meta[^>]*property=["']${propiedad}["'][^>]*content=["']([^"']*)["']`, 'i');
  const alReves = new RegExp(`<meta[^>]*content=["']([^"']*)["'][^>]*property=["']${propiedad}["']`, 'i');
  const m = html.match(re) || html.match(alReves);
  return m ? decodificar(m[1]) : '';
}

// Devuelve 0 cuando no lo encuentra, y el que llama tiene que decirlo en pantalla. Un patrón que
// dejó de casar porque rediseñaron la página no puede acabar en un producto de precio cero.
//
// `decimal` es el carácter que ESE suplidor usa para los decimales, y no se adivina mirando la
// cifra: «1.250» son mil doscientos cincuenta en una tienda y uno con veinticinco en otra, y no
// hay nada en el texto que lo distinga. Lo declara el suplidor; por defecto, el punto.
function precioPorPatron(html, patron, decimal) {
  if (!patron) return 0;
  const m = String(html || '').match(patron);
  if (!m) return 0;
  const crudo = String(m[1]);
  // El separador de miles es el OTRO: se quita, y el decimal se normaliza a punto.
  const normalizado = decimal === ','
    ? crudo.replace(/\./g, '').replace(',', '.')
    : crudo.replace(/,/g, '');
  const n = Number(normalizado);
  return Number.isFinite(n) && n > 0 ? Math.round(n * 100) / 100 : 0;
}

function desdeHtml(html, cfg, ajustes, tasa) {
  const h = String(html || '');
  let nombre = metaOpenGraph(h, 'og:title');
  if (cfg.quitarDelNombre) nombre = nombre.replace(cfg.quitarDelNombre, '');
  const costo = precioPorPatron(h, cfg.precio, cfg.decimal);
  const foto = metaOpenGraph(h, 'og:image');
  const cifras = cifrasDeImportacion(costo, cfg.moneda, ajustes, tasa);
  const avisos = [];
  if (!costo) avisos.push('SIN_PRECIO');
  if (!nombre) avisos.push('SIN_NOMBRE');
  if (costo && cifras.aviso) avisos.push(cifras.aviso);

  return {
    nombre: limpio(nombre, 160),
    descripcion: limpio(metaOpenGraph(h, 'og:description'), 2000),
    costo,
    moneda: cfg.moneda,
    costoLocal: cifras.costoLocal,
    monedaLocal: cifras.monedaLocal,
    tasa: cifras.tasa,
    precioSugerido: cifras.precioSugerido,
    sku: '',
    garantia: '',
    categoriaOrigen: '',
    disponibleEnSuplidor: false,
    fotos: /^https:\/\//.test(foto) ? [foto] : [],
    avisos,
  };
}

const MENSAJES_AVISO = {
  SIN_PRECIO: 'No encontré el precio en esa página. Escríbelo tú.',
  SIN_NOMBRE: 'No encontré el nombre. Escríbelo tú.',
  MONEDA_DISTINTA: 'Ese suplidor cotizó en otra moneda de la habitual. Revisa la cifra.',
  FOTOS_NO_COPIADAS: 'No pude copiar las fotos a tu almacén. Súbelas a mano.',
  SIN_TASA: 'Este suplidor cotiza en dólares y no pude conseguir la tasa del Banco Central, así que no te propongo precio. Convierte tú.',
  TASA_VIEJA: 'La tasa del Banco Central que tengo lleva varios días sin actualizarse. Comprueba el cambio antes de publicar.',
  MONEDA_SIN_CAMBIO: 'No sé convertir esa moneda a la de tu tienda, así que no te propongo precio. El costo queda tal como lo cotiza el suplidor.',
};

module.exports = {
  SUPLIDORES, AJUSTES_POR_DEFECTO, MAX_FOTOS, MENSAJES_AVISO, MONEDA_LOCAL_POR_DEFECTO,
  tablaDeSuplidores, monedaLocal, costoEnMonedaLocal, cifrasDeImportacion,
  suplidorDe, destinoDe, motivoDeRechazo, esDireccionPrivada, slugPorDefecto, apiPorDefecto,
  skuPorDefecto, apiPorSkuPorDefecto, SKU_MAX, fallaDeEstado,
  decodificar, textoDeHtml, metaOpenGraph, precioPorPatron,
  ajustesDeImportacion, precioDeVenta, desdeWoo, desdeHtml,
};
