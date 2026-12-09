const { put, del, get } = require('@vercel/blob');
const { kvGet } = require('../_lib/kv.cjs');
const { AUTH_KEY, verifyToken, extractBearer } = require('../_lib/auth.cjs');
const { parseDataUrl, buildPathname, blobConfigured, opcionesDeAlmacen, esPrivado } = require('../_lib/upload-logic.cjs');
const { urlsDeRespaldos } = require('../_lib/backup-logic.cjs');
const { BACKUP_KEY } = require('../_lib/claves.cjs');

const MENSAJES = {
  INVALID_IMAGE: 'La imagen no se pudo leer.',
  UNSUPPORTED_IMAGE_TYPE: 'Formato no admitido. Usa JPG, PNG o WebP.',
  IMAGE_TOO_LARGE: 'La imagen es demasiado grande.',
};

module.exports = async function handler(req, res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'POST,DELETE,OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');
  if (req.method === 'OPTIONS') return res.status(200).end();
  if (req.method !== 'POST' && req.method !== 'DELETE' && req.method !== 'GET') return res.status(405).json({ error: 'METHOD_NOT_ALLOWED' });

  // Sin bucket configurado el panel sigue funcionando: guarda la foto incrustada como antes.
  if (!blobConfigured()) return res.status(503).json({ error: 'BLOB_NOT_CONFIGURED', message: 'El almacenamiento de imágenes todavía no está configurado.' });

  try {
    const admin = await kvGet(AUTH_KEY);
    if (!admin) return res.status(400).json({ error: 'NOT_SETUP' });
    const token = extractBearer(req);
    if (!verifyToken(token, admin.secret)) return res.status(401).json({ error: 'UNAUTHORIZED' });

    let body = req.body;
    if (typeof body === 'string') { try { body = JSON.parse(body); } catch { body = {}; } }

    // Borra fotos que el catalogo ya no usa. Se llama despues de guardar, con las URLs que
    // desaparecieron, para que el almacen no acumule huerfanas.
    if (req.method === 'DELETE') {
      const pedidas = (Array.isArray(body && body.urls) ? body.urls : []).filter((u) => typeof u === 'string' && /^https?:\/\//.test(u)).slice(0, 50);
      if (!pedidas.length) return res.status(200).json({ ok: true, borradas: 0 });
      // Una foto que el catalogo de hoy ya no usa puede seguir viva en el historial. Borrarla
      // dejaria esa copia con imagenes rotas, asi que el historial manda sobre la limpieza.
      const enRespaldos = urlsDeRespaldos((await kvGet(BACKUP_KEY)) || []);
      const urls = pedidas.filter((u) => !enRespaldos.has(u));
      if (!urls.length) return res.status(200).json({ ok: true, borradas: 0, conservadas: pedidas.length });
      let borradas = 0;
      for (const url of urls) {
        // Una a una: si una URL no pertenece al almacen, no debe impedir borrar las demas.
        try { await del(url, opcionesDeAlmacen()); borradas += 1; } catch (e) { console.error('no se pudo borrar', url, e && e.message); }
      }
      return res.status(200).json({ ok: true, borradas, conservadas: pedidas.length - urls.length });
    }

    // Servir un archivo privado al dueño. Es la otra mitad de guardarlo privado: si nadie
    // puede verlo, tampoco sirve. Llega aqui con el token del panel ya comprobado arriba, se
    // trae del almacen y se devuelven los bytes. No se redirige a una URL firmada: una URL
    // firmada se puede reenviar, y el punto entero era que esto no circule.
    if (req.method === 'GET') {
      const url = String((req.query && req.query.archivo) || '');
      if (!/^https?:\/\//.test(url)) return res.status(400).json({ error: 'ARCHIVO_INVALIDO' });
      // Primero privado, y si no, publico: las evidencias de antes de este cambio siguen siendo
      // publicas y tienen que poder verse igual.
      let archivo = null;
      for (const access of ['private', 'public']) {
        try { archivo = await get(url, { access, ...opcionesDeAlmacen() }); if (archivo) break; } catch { /* se prueba el otro */ }
      }
      if (!archivo || !archivo.stream) return res.status(404).json({ error: 'ARCHIVO_NO_ENCONTRADO' });
      const bytes = Buffer.from(await new Response(archivo.stream).arrayBuffer());
      res.setHeader('Content-Type', (archivo.blob && archivo.blob.contentType) || 'application/octet-stream');
      // Nada de cache compartida: esto es un comprobante bancario.
      res.setHeader('Cache-Control', 'private, no-store');
      res.statusCode = 200;
      return res.end(bytes);
    }

    const { buffer, mime, ext } = parseDataUrl(body && body.dataUrl);
    const ruta = buildPathname(ext, body.prefix);
    const privado = esPrivado(body.prefix);
    const opciones = { contentType: mime, addRandomSuffix: false, ...opcionesDeAlmacen() };

    if (!privado) {
      const blob = await put(ruta, buffer, { access: 'public', ...opciones });
      return res.status(201).json({ ok: true, url: blob.url, privado: false });
    }

    // Un comprobante se guarda privado, PERO solo si despues se puede volver a leer.
    //
    // Los blobs privados no estan en todos los planes, y hay dos formas de que esto salga mal:
    // que `put` falle —se ve enseguida— y que `put` funcione y luego no se pueda recuperar el
    // archivo. La segunda es la mala: el dueño sube el comprobante, se queda tranquilo, y el
    // dia que lo necesita descubre que no puede abrirlo.
    //
    // Asi que la subida se comprueba a si misma: se guarda, se intenta leer, y si no se puede
    // se vuelve a guardar en abierto y se borra el privado. Cuesta una lectura de unos 30KB en
    // una operacion que se hace de vez en cuando; a cambio, nunca queda un comprobante que no
    // se pueda abrir.
    try {
      const blob = await put(ruta, buffer, { access: 'private', ...opciones });
      const prueba = await get(blob.url, { access: 'private', ...opcionesDeAlmacen() });
      if (!prueba || !prueba.stream) throw new Error('el archivo privado no se pudo releer');
      // Se consume el flujo para no dejar la conexion a medias.
      await new Response(prueba.stream).arrayBuffer();
      return res.status(201).json({ ok: true, url: blob.url, privado: true });
    } catch (e) {
      console.error('almacen privado no utilizable, se guarda en abierto', e && e.message);
      try { await del(ruta, opcionesDeAlmacen()); } catch { /* puede que ni llegara a existir */ }
      const blob = await put(ruta, buffer, { access: 'public', ...opciones });
      return res.status(201).json({ ok: true, url: blob.url, privado: false, aviso: 'PRIVADO_NO_DISPONIBLE' });
    }
  } catch (e) {
    const message = MENSAJES[e.message];
    if (message) return res.status(400).json({ error: e.message, message });
    console.error('upload error', e);
    // A este punto solo se llega con sesion de admin, asi que el detalle va en la respuesta.
    // Sin el, un fallo del almacen era un "no se pudo" a ciegas: habia que abrir los registros
    // de Vercel para enterarse de si faltaba una credencial, si el almacen no existia o si era
    // un problema de red. El dueño ve el motivo y puede actuar.
    return res.status(500).json({ error: 'SERVER_ERROR', message: 'No se pudo subir la imagen.', detalle: String((e && e.message) || e).slice(0, 300) });
  }
};
