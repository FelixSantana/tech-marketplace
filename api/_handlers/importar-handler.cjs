// Traer un producto desde la página de un suplidor. Cuelga de /api/catalog?recurso=importar.
//
// Aquí está la parte que toca la red; las decisiones —qué suplidores, de dónde sale cada dato,
// cómo se calcula el precio— están en api/_lib/importador.cjs, que se puede probar sin salir a
// internet y tiene sus pruebas.
//
// NO ESCRIBE EN EL CATÁLOGO. Devuelve un borrador y ya. El producto entra cuando el dueño pulsa
// Guardar en el formulario de siempre, que es donde ve lo que va a publicar.

const { put } = require('@vercel/blob');
const { kvGet } = require('../_lib/kv.cjs');
const { AUTH_KEY, verifyToken, extractBearer } = require('../_lib/auth.cjs');
const { buildPathname, blobConfigured, opcionesDeAlmacen, TIPOS_PERMITIDOS, MAX_BYTES } = require('../_lib/upload-logic.cjs');
const { destinoDe, motivoDeRechazo, suplidorDe, desdeWoo, desdeHtml, esDireccionPrivada, fallaDeEstado, tablaDeSuplidores, monedaLocal, MAX_FOTOS } = require('../_lib/importador.cjs');
const { hostLimpio, monedaLimpia, suplidoresDeAjustes, MAX_SUPLIDORES } = require('../_lib/suplidores.cjs');
const dns = require('node:dns').promises;

const { CATALOG_KEY } = require('../_lib/claves.cjs');
const TIEMPO_MS = 12000;
const MAX_PAGINA = 2 * 1024 * 1024;
const MAX_SALTOS = 3;

// Se nombran los que hay DE VERDAD en esta tienda, no una lista fija: el dueño que acaba de
// añadir su suplidor tiene que verlo en el mensaje, o creerá que no se guardó.
function nombresDeSuplidores(tabla) {
  const nombres = Object.values(tabla).map((s) => s.nombre);
  if (nombres.length <= 1) return nombres[0] || 'ningún suplidor';
  return `${nombres.slice(0, -1).join(', ')} y ${nombres[nombres.length - 1]}`;
}

// Comprueba a dónde apunta de verdad un nombre antes de pedirle nada.
//
// Se mira la IP y no el nombre porque un nombre de la lista podría resolver a una dirección
// interna, y porque el salto que se olvida es siempre el de una redirección. Queda un hueco
// conocido —entre esta consulta y la conexión, el DNS podría cambiar de respuesta— que no se
// tapa aquí: con la lista de suplidores cerrada a dos tiendas reales, esto es el segundo
// cerrojo, no el primero.
async function destinoSeguro(url) {
  const u = new URL(url);
  if (u.protocol !== 'https:') throw new Error('DESTINO_NO_PERMITIDO');
  let direcciones;
  try { direcciones = await dns.lookup(u.hostname, { all: true }); }
  catch { throw new Error('DESTINO_NO_RESUELVE'); }
  if (!direcciones.length || direcciones.some((d) => esDireccionPrivada(d.address))) throw new Error('DESTINO_NO_PERMITIDO');
}

// Una descarga con todos los topes puestos: tiempo, tamaño, saltos, y la IP revisada en cada
// salto. Devuelve los bytes y el tipo; quien llama decide qué hacer con ellos.
async function traer(url, maxBytes) {
  let actual = url;
  for (let salto = 0; salto <= MAX_SALTOS; salto += 1) {
    await destinoSeguro(actual);
    const corte = new AbortController();
    const reloj = setTimeout(() => corte.abort(), TIEMPO_MS);
    let r;
    try {
      r = await fetch(actual, {
        redirect: 'manual',
        signal: corte.signal,
        // Se identifica por lo que es. No se disfraza de navegador: si una tienda no quiere
        // que la lean así, la respuesta correcta es hablar con ella, no esconderse.
        headers: { 'User-Agent': 'catalogo-importador/1.0', Accept: 'application/json, text/html' },
      });
    } finally { clearTimeout(reloj); }

    if (r.status >= 300 && r.status < 400) {
      const siguiente = r.headers.get('location');
      if (!siguiente) throw new Error('RESPUESTA_INVALIDA');
      actual = new URL(siguiente, actual).toString();
      continue;
    }
    if (!r.ok) throw new Error(fallaDeEstado(r.status));

    const declarado = Number(r.headers.get('content-length'));
    if (Number.isFinite(declarado) && declarado > maxBytes) throw new Error('DEMASIADO_GRANDE');
    const bytes = Buffer.from(await r.arrayBuffer());
    // Se vuelve a comprobar: la cabecera la escribe el otro lado y puede mentir.
    if (bytes.length > maxBytes) throw new Error('DEMASIADO_GRANDE');
    return { bytes, tipo: String(r.headers.get('content-type') || '').split(';')[0].trim().toLowerCase() };
  }
  throw new Error('DEMASIADAS_REDIRECCIONES');
}

// Copia las fotos del suplidor al almacén propio.
//
// Enlazar a las suyas sale gratis hasta el día que las borran y el catálogo se queda con huecos
// —y mientras tanto se les gasta el ancho de banda—. Si el almacén no está disponible NO se
// enlaza a escondidas: se devuelven sin fotos y con un aviso, para que se vea.
async function copiarFotos(urls) {
  const copiadas = [];
  for (const origen of urls.slice(0, MAX_FOTOS)) {
    try {
      const { bytes, tipo } = await traer(origen, MAX_BYTES);
      const ext = TIPOS_PERMITIDOS[tipo];
      // Solo imágenes de verdad, y juzgadas por lo que el servidor dice que son: un .png que
      // llega como text/html no es una foto, es una página de error.
      if (!ext) continue;
      const blob = await put(buildPathname(ext, 'productos'), bytes, {
        access: 'public', contentType: tipo, addRandomSuffix: false, ...opcionesDeAlmacen(),
      });
      copiadas.push(blob.url);
    } catch (e) {
      // Una foto que falla no tumba la importación entera: el resto del producto sigue valiendo.
      console.error('no se pudo copiar la foto', origen, e && e.message);
    }
  }
  return copiadas;
}

const MENSAJES = {
  URL_REQUERIDA: 'Pega la dirección del producto.',
  HOST_INVALIDO: 'Eso no parece la dirección de una tienda. Pega el enlace completo de un producto, empezando por https://',
  YA_ESTA: 'Ese suplidor ya está en tu lista.',
  DEMASIADOS: `No puedes tener más de ${MAX_SUPLIDORES} suplidores.`,
  NO_ES_WOOCOMMERCE: 'Esa tienda no publica su catálogo de la forma que sé leer. Este importador solo funciona con tiendas hechas en WooCommerce.',
  NO_ENCONTRADO: 'Ese producto ya no está en la página del suplidor.',
  SUPLIDOR_NIEGA: 'El suplidor no deja que un programa lea su página.',
  SUPLIDOR_SATURADO: 'El suplidor recibió demasiadas peticiones seguidas. Prueba en unos minutos.',
  DESTINO_NO_PERMITIDO: 'Esa dirección no se puede consultar.',
  DESTINO_NO_RESUELVE: 'No encontré ese servidor.',
  DEMASIADO_GRANDE: 'La página del suplidor pesa demasiado.',
  DEMASIADAS_REDIRECCIONES: 'La dirección da demasiadas vueltas.',
  RESPUESTA_INVALIDA: 'El suplidor respondió algo que no pude leer.',
};

// La tasa del dólar, solo cuando hace falta.
//
// Se pide únicamente si el suplidor cotiza en otra moneda que la tienda: importar de Data
// Import, que cotiza en pesos, no tiene por qué esperar a una consulta al Banco Central. Y si
// no se consigue, se sigue adelante sin ella: el borrador saldrá sin precio sugerido y con el
// aviso, que es mejor que no poder importar.
// `siempre` es para la prueba de un suplidor nuevo: ahí la moneda que lleva el candidato es
// provisional —la de verdad la declara la tienda en su respuesta, y todavía no se ha leído—,
// así que no se puede decidir por `cfg.moneda`. Y es una acción manual, de una en una.
async function tasaSiHaceFalta(cfg, settings, siempre) {
  if (!siempre && String(cfg && cfg.moneda || '').toUpperCase() === monedaLocal(settings)) return null;
  try { return await require('./tasa-handler.cjs').tasaVigente(); }
  catch (e) { console.error('tasa para importar', e && e.message); return null; }
}

// Baja la página del destino y la convierte en borrador. Lanza con una de las claves de MENSAJES.
async function traerBorrador(destino, settings, { tasaSiempre = false } = {}) {
  const tasa = await tasaSiHaceFalta(destino.cfg, settings, tasaSiempre);
  const { bytes } = await traer(destino.url, MAX_PAGINA);
  const texto = bytes.toString('utf8');
  if (destino.tipo !== 'json') return desdeHtml(texto, destino.cfg, settings, tasa);
  let datos;
  try { datos = JSON.parse(texto); } catch { throw new Error('RESPUESTA_INVALIDA'); }
  const borrador = desdeWoo(datos, destino.cfg, settings, tasa);
  if (!borrador) throw new Error('NO_ENCONTRADO');
  return borrador;
}

// La misma traducción de fallo para importar y para probar: el 403 de una protección anti-bots
// significa lo mismo en los dos sitios, y el consejo también.
function responderFallo(res, e, nombre, url) {
  const clave = MENSAJES[e && e.message] ? e.message : 'RESPUESTA_INVALIDA';
  if (clave === 'RESPUESTA_INVALIDA') console.error('importar', url, e && e.message);
  // El "no te quiero" lleva instrucciones: es lo único que lo levanta, y no depende de
  // nosotros. Sin esto el dueño se queda pulsando el botón pensando que es cosa del enlace.
  if (clave === 'SUPLIDOR_NIEGA') {
    return res.status(502).json({
      error: clave,
      message: `${nombre} está bloqueando las peticiones automáticas, así que no puedo leer esta página.`,
      ayuda: `No es culpa del enlace: su servidor rechaza a cualquier programa que no tenga autorizado, y esperar no lo arregla. Pídele a ${nombre} que autorice el acceso a su API pública de productos. Mientras tanto, copia los datos a mano.`,
    });
  }
  if (clave === 'NO_ENCONTRADO') return res.status(404).json({ error: clave, message: MENSAJES.NO_ENCONTRADO });
  return res.status(clave === 'SUPLIDOR_SATURADO' ? 502 : 400).json({ error: clave, message: MENSAJES[clave] });
}

// --- Probar un suplidor nuevo, antes de guardarlo ---
//
// El dueño pega el enlace de un producto cualquiera de la tienda que quiere añadir y esto le
// dice si se puede leer y QUÉ se leyó. Guardar un host a ciegas y descubrir tres días después
// que la tienda no tiene API es la forma de que deje de confiar en el importador.
//
// No copia fotos ni escribe nada: solo enseña. El host todavía no está en su lista, así que se
// mete como candidato de usar y tirar en esta misma llamada.
async function probarSuplidor(res, url, body, settings, yaTiene) {
  const host = hostLimpio(url);
  if (!host) return res.status(400).json({ error: 'HOST_INVALIDO', message: MENSAJES.HOST_INVALIDO });
  // Se mira contra la tabla ENTERA, no solo contra su lista: Data Import y Omega Tech vienen de
  // fábrica y añadirlos otra vez solo serviría para tapar su configuración buena con una peor.
  if (tablaDeSuplidores(yaTiene)[host]) return res.status(400).json({ error: 'YA_ESTA', message: MENSAJES.YA_ESTA });
  if (yaTiene.length >= MAX_SUPLIDORES) return res.status(400).json({ error: 'DEMASIADOS', message: MENSAJES.DEMASIADOS });

  // La moneda de la prueba es provisional: sirve para armar el candidato y nada más. La de
  // verdad la elige él en el formulario, viendo antes la que declaró la tienda (monedaDeLaTienda).
  const moneda = monedaLimpia(body && body.moneda) || 'DOP';
  const destino = destinoDe(url, [{ host, moneda, nombre: host }]);
  if (!destino) return res.status(400).json({ error: 'HOST_INVALIDO', message: MENSAJES.HOST_INVALIDO });

  let borrador;
  try {
    borrador = await traerBorrador(destino, settings, { tasaSiempre: true });
  } catch (e) {
    // Una tienda que no es WooCommerce contesta la API con un 404 o con HTML, y eso aquí no es
    // un fallo del enlace: es la respuesta a la pregunta que se estaba haciendo.
    if (e && (e.message === 'NO_ENCONTRADO' || e.message === 'RESPUESTA_INVALIDA')) {
      return res.status(400).json({ error: 'NO_ES_WOOCOMMERCE', message: MENSAJES.NO_ES_WOOCOMMERCE });
    }
    return responderFallo(res, e, host, url);
  }

  return res.status(200).json({
    ok: true,
    host,
    monedaDeLaTienda: borrador.moneda,
    producto: {
      nombre: borrador.nombre,
      costo: borrador.costo,
      moneda: borrador.moneda,
      costoLocal: borrador.costoLocal,
      monedaLocal: borrador.monedaLocal,
      tasa: borrador.tasa,
      foto: borrador.fotos[0] || '',
    },
  });
}

module.exports = async function importar(req, res, body) {
  if (req.method !== 'POST') return res.status(405).json({ error: 'METHOD_NOT_ALLOWED' });

  // El reparto de catalog-handler manda aquí antes de comprobar nada, igual que con las fotos,
  // así que la sesión se comprueba aquí dentro. Esto es solo del dueño: no hay nada público.
  const admin = await kvGet(AUTH_KEY);
  if (!admin) return res.status(400).json({ error: 'NOT_SETUP' });
  if (!verifyToken(extractBearer(req), admin.secret)) return res.status(401).json({ error: 'UNAUTHORIZED' });

  // El margen y el redondeo son ajustes de la tienda. Se leen DESPUÉS de comprobar la sesión:
  // una petición sin token no tiene por qué costar una lectura de la base.
  const settings = ((await kvGet(CATALOG_KEY)) || {}).settings || {};

  const url = String((body && body.url) || '').trim();
  if (!url) return res.status(400).json({ error: 'URL_REQUERIDA', message: MENSAJES.URL_REQUERIDA });

  // Los suplidores de Ajustes se vuelven a limpiar en cada llamada: son datos guardados, y el
  // servidor no los sanea al escribirlos (ver api/_lib/suplidores.cjs).
  const deAjustes = suplidoresDeAjustes(settings);

  if (body && body.probar) return probarSuplidor(res, url, body, settings, deAjustes);

  const destino = destinoDe(url, deAjustes);
  if (!destino) {
    // El enlace es de una tienda que SÍ se admite, pero no apunta a un producto: la portada,
    // el carrito, una categoría. Decirle aquí que el suplidor no está admitido —con su nombre
    // en la lista que tiene encima— es mandarlo a arreglar lo que no está roto.
    if (motivoDeRechazo(url, deAjustes) === 'ENLACE_NO_RECONOCIDO') {
      const suplidor = suplidorDe(url, deAjustes);
      return res.status(400).json({
        error: 'ENLACE_NO_RECONOCIDO',
        message: `Ese enlace de ${suplidor.cfg.nombre} no apunta a un producto.`,
        ayuda: 'Abre el producto en su página y copia la dirección de la barra, o pega una que lleve el SKU.',
      });
    }
    return res.status(400).json({
      error: 'SUPLIDOR_NO_ADMITIDO',
      message: `Por ahora solo puedo leer de ${nombresDeSuplidores(tablaDeSuplidores(deAjustes))}.`,
      ayuda: 'Si compras en otra tienda, añádela en Ajustes → Suplidores.',
    });
  }

  let borrador;
  try {
    borrador = await traerBorrador(destino, settings);
  } catch (e) {
    return responderFallo(res, e, destino.cfg.nombre, url);
  }

  const origen = borrador.fotos;
  if (origen.length && blobConfigured()) borrador.fotos = await copiarFotos(origen);
  else borrador.fotos = [];
  if (origen.length && !borrador.fotos.length) borrador.avisos = [...borrador.avisos, 'FOTOS_NO_COPIADAS'];

  return res.status(200).json({
    ok: true,
    suplidor: destino.cfg.nombre,
    origen: url,
    producto: borrador,
  });
};
