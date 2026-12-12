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
const { destinoDe, desdeWoo, desdeHtml, esDireccionPrivada, fallaDeEstado, SUPLIDORES, MAX_FOTOS } = require('../_lib/importador.cjs');
const dns = require('node:dns').promises;

const { CATALOG_KEY } = require('../_lib/claves.cjs');
const TIEMPO_MS = 12000;
const MAX_PAGINA = 2 * 1024 * 1024;
const MAX_SALTOS = 3;

const nombresDeSuplidores = () => Object.values(SUPLIDORES).map((s) => s.nombre).join(' y ');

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
  SUPLIDOR_NO_ADMITIDO: `Por ahora solo puedo leer de ${nombresDeSuplidores()}.`,
  NO_ENCONTRADO: 'Ese producto ya no está en la página del suplidor.',
  SUPLIDOR_NIEGA: 'El suplidor no deja que un programa lea su página.',
  SUPLIDOR_SATURADO: 'El suplidor recibió demasiadas peticiones seguidas. Prueba en unos minutos.',
  DESTINO_NO_PERMITIDO: 'Esa dirección no se puede consultar.',
  DESTINO_NO_RESUELVE: 'No encontré ese servidor.',
  DEMASIADO_GRANDE: 'La página del suplidor pesa demasiado.',
  DEMASIADAS_REDIRECCIONES: 'La dirección da demasiadas vueltas.',
  RESPUESTA_INVALIDA: 'El suplidor respondió algo que no pude leer.',
};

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

  const destino = destinoDe(url);
  if (!destino) return res.status(400).json({ error: 'SUPLIDOR_NO_ADMITIDO', message: MENSAJES.SUPLIDOR_NO_ADMITIDO });

  let borrador;
  try {
    const { bytes } = await traer(destino.url, MAX_PAGINA);
    const texto = bytes.toString('utf8');
    if (destino.tipo === 'json') {
      let datos;
      try { datos = JSON.parse(texto); } catch { throw new Error('RESPUESTA_INVALIDA'); }
      borrador = desdeWoo(datos, destino.cfg, settings);
      if (!borrador) return res.status(404).json({ error: 'NO_ENCONTRADO', message: MENSAJES.NO_ENCONTRADO });
    } else {
      borrador = desdeHtml(texto, destino.cfg, settings);
    }
  } catch (e) {
    const clave = MENSAJES[e && e.message] ? e.message : 'RESPUESTA_INVALIDA';
    if (clave === 'RESPUESTA_INVALIDA') console.error('importar', url, e && e.message);
    const nombre = destino.cfg.nombre;
    // El "no te quiero" lleva instrucciones: es lo único que lo levanta, y no depende de
    // nosotros. Sin esto el dueño se queda pulsando el botón pensando que es cosa del enlace.
    if (clave === 'SUPLIDOR_NIEGA') {
      return res.status(502).json({
        error: clave,
        message: `${nombre} está bloqueando las peticiones automáticas, así que no puedo leer esta página.`,
        ayuda: `No es culpa del enlace: su servidor rechaza a cualquier programa que no tenga autorizado, y esperar no lo arregla. Pídele a ${nombre} que autorice el acceso a su API pública de productos. Mientras tanto, copia los datos a mano.`,
      });
    }
    return res.status(clave === 'SUPLIDOR_SATURADO' ? 502 : 400).json({ error: clave, message: MENSAJES[clave] });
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
