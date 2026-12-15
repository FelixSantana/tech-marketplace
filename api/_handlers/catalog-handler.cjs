const { kvGet, kvSet, kvConfigured } = require('../_lib/kv.cjs');
const { AUTH_KEY, verifyToken, extractBearer } = require('../_lib/auth.cjs');
const { catalogVersion, prepareCatalogWrite, bumpVersion, catalogoPublico } = require('../_lib/catalog-logic.cjs');
const { agregarRespaldo, conFotosDe, resumenDeRespaldos } = require('../_lib/backup-logic.cjs');
const { CATALOG_KEY, RESERVED_KEY, BACKUP_KEY } = require('../_lib/claves.cjs');
const DEFAULT_DATA = {
  // Una tienda nueva nace SIN nombre, no con el de otra. El vacio es lo que hace que la
  // cabecera enseñe el marcador de posicion y el dueño sepa que le toca escribir el suyo.
  settings: { storeName: '', tagline: '', whatsapp: '', currency: 'RD$', logo: '', configured: false },
  products: [],
  categories: [{ name: 'Laptops', emoji: '💻' }, { name: 'Celulares', emoji: '📱' }, { name: 'Accesorios', emoji: '🎧' }, { name: 'Servicios', emoji: '🛠️' }]
};
// El historial es una red de seguridad, no parte del guardado: si Redis falla al escribirlo, el
// catalogo ya quedo guardado y no se le devuelve un error al admin por eso.
async function respaldar(catalog) {
  try {
    const lista = (await kvGet(BACKUP_KEY)) || [];
    const proxima = agregarRespaldo(lista, catalog);
    if (proxima !== lista) await kvSet(BACKUP_KEY, proxima);
  } catch { /* el historial puede esperar; el catalogo no */ }
}

module.exports = async function handler(req, res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET,POST,DELETE,OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');
  // Rastrear si, indexar no.
  //
  // robots.txt abre /api/catalog porque sin el la tienda se pinta vacia y Google la daba por
  // Soft 404. Pero abrirlo al rastreo tambien lo vuelve indexable, y lo que hay detras es un JSON
  // de 28 KB: no es una pagina, no le sirve a nadie que la busque y competiria en resultados con
  // las paginas de verdad. Esta cabecera es la unica forma de decir "leelo para pintar la tienda,
  // pero no lo publiques": dentro del JSON no cabe una etiqueta <meta>.
  res.setHeader('X-Robots-Tag', 'noindex');
  if (req.method === 'OPTIONS') return res.status(200).end();

  // Subir y borrar fotos cuelga de esta funcion: /api/catalog?recurso=upload.
  //
  // El plan de Vercel de esta tienda permite 12 funciones y estaban las 12 ocupadas. Esta es la
  // fusion que menos duele: las fotos SON del catalogo —se suben desde el formulario de un
  // producto y se borran cuando se borra el producto—, asi que la ruta queda donde ya vivia su
  // dueño. Y libera un hueco para lo que venga.
  //
  // Se reparte ANTES de kvConfigured porque subir no necesita Redis, y se carga con un require
  // perezoso: un problema de @vercel/blob no puede tumbar el archivo entero y con el la lectura
  // del catalogo, que es lo que pinta la tienda. La misma leccion que con web-push.
  if (req.query && req.query.recurso === 'upload') {
    try { return await require('./upload-handler.cjs')(req, res); }
    catch (e) { console.error('upload error', e); return res.status(500).json({ error: 'SERVER_ERROR', message: 'No se pudo procesar la imagen.' }); }
  }

  if (!kvConfigured()) return res.status(503).json({ error: 'DB_NOT_CONNECTED' });
  try {
    // Importar un producto desde la pagina de un suplidor: /api/catalog?recurso=importar.
    //
    // Cuelga de aqui por lo mismo que las fotos: es material del catalogo y el plan tiene las
    // funciones contadas. Y con el mismo require perezoso, para que un fallo suyo —sale a
    // internet, que es lo mas fragil que hay— no pueda tumbar la lectura del catalogo, que es
    // lo que pinta la tienda. Este si necesita la base, porque lee el margen de los ajustes.
    if (req.query && req.query.recurso === 'importar') {
      let cuerpo = req.body;
      if (typeof cuerpo === 'string') { try { cuerpo = JSON.parse(cuerpo); } catch { cuerpo = {}; } }
      try { return await require('./importar-handler.cjs')(req, res, cuerpo); }
      catch (e) { console.error('importar error', e); return res.status(500).json({ error: 'SERVER_ERROR', message: 'No se pudo importar el producto.' }); }
    }
    // La tasa del dolar del Banco Central: /api/catalog?recurso=tasa.
    //
    // Aqui por lo mismo que las dos de arriba, y con el mismo require perezoso: sale a internet
    // a por un Excel de 350 KB y nada de eso puede tumbar la lectura del catalogo. Es un dato
    // publico —lo mismo que ve cualquiera en bancentral.gov.do—, asi que no pide token.
    if (req.query && req.query.recurso === 'tasa') {
      try { return await require('./tasa-handler.cjs')(req, res); }
      catch (e) { console.error('tasa error', e); return res.status(503).json({ error: 'SIN_TASA', message: 'No pude conseguir la tasa del Banco Central.' }); }
    }
    // reservas viaja junto al catalogo para que la tienda muestre lo disponible, no el stock en
    // bodega. No se guarda dentro del catalogo: lo mantiene el manejador de ordenes.
    if (req.method === 'GET' && req.query && req.query.respaldos) {
      const admin = await kvGet(AUTH_KEY);
      if (!admin || !verifyToken(extractBearer(req), admin.secret)) return res.status(401).json({ error: 'UNAUTHORIZED' });
      return res.status(200).json({ respaldos: resumenDeRespaldos((await kvGet(BACKUP_KEY)) || []) });
    }
    if (req.method === 'GET') { const data = (await kvGet(CATALOG_KEY)) || DEFAULT_DATA; const reservas = (await kvGet(RESERVED_KEY)) || {}; return res.status(200).json(catalogoPublico({ ...data, reservas })); }
    if (req.method === 'POST') {
      const admin = await kvGet(AUTH_KEY);
      if (!admin) return res.status(400).json({ error: 'NOT_SETUP' });
      const token = extractBearer(req);
      if (!verifyToken(token, admin.secret)) return res.status(401).json({ error: 'UNAUTHORIZED' });
      let body = req.body;
      if (typeof body === 'string') { try { body = JSON.parse(body); } catch { body = {}; } }
      // Restaurar: el catalogo de hoy se respalda primero, asi que restaurar tambien se deshace.
      if (body && body.accion === 'restaurar') {
        const lista = (await kvGet(BACKUP_KEY)) || [];
        const elegido = lista.find((r) => String(r.ts) === String(body.ts));
        if (!elegido) return res.status(404).json({ error: 'BACKUP_NOT_FOUND' });
        const actual = (await kvGet(CATALOG_KEY)) || DEFAULT_DATA;
        await respaldar(actual);
        const restaurado = bumpVersion({ ...conFotosDe(elegido.data, actual), version: catalogVersion(actual) });
        await kvSet(CATALOG_KEY, restaurado);
        return res.status(200).json({ ok: true, version: restaurado.version });
      }
      if (!body || !body.settings) return res.status(400).json({ error: 'BAD_REQUEST' });
      // Solo se acepta un guardado que parta de la ultima version: una copia vieja del panel
      // no puede pisar un descuento de stock hecho al completar una orden.
      const stored = await kvGet(CATALOG_KEY);
      let next;
      try { next = prepareCatalogWrite(stored, body); }
      catch { return res.status(409).json({ error: 'CATALOG_CONFLICT', message: 'El catálogo cambió mientras editabas.', version: catalogVersion(stored) }); }
      await kvSet(CATALOG_KEY, next);
      await respaldar(next);
      return res.status(200).json({ ok: true, version: next.version });
    }
    return res.status(405).json({ error: 'METHOD_NOT_ALLOWED' });
  } catch { return res.status(500).json({ error: 'SERVER_ERROR' }); }
};
