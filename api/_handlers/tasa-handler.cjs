// La tasa del dólar del Banco Central. Cuelga de /api/catalog?recurso=tasa.
//
// Aquí está solo lo que toca la red y la caché; leer el Excel es api/_lib/tasa.cjs, que se
// prueba sin salir a internet.
//
// POR QUÉ SE CACHEA EN LA BASE Y NO EN MEMORIA: cada petición a Vercel puede caer en un proceso
// recién arrancado, así que una variable global se pierde casi siempre. Sin caché compartida,
// cada importación bajaría 350 KB del Banco Central; con ella, se baja una vez cada seis horas
// para toda la tienda.
//
// Y SI EL BANCO CENTRAL NO CONTESTA, SE USA LA ÚLTIMA GUARDADA. Una tasa de ayer sirve para
// orientar un precio; quedarse sin ninguna, no. Lo que no se hace nunca es enseñarla sin decir
// de cuándo es: eso lo garantiza describirTasa, que siempre devuelve la fecha.

const { kvGet, kvSet } = require('../_lib/kv.cjs');
const { TASA_KEY } = require('../_lib/claves.cjs');
const { URL_BCRD, tasaDeXlsx, hayQueRefrescar, describirTasa } = require('../_lib/tasa.cjs');
const { hoyEnRD } = require('../_lib/metricas.cjs');

const TIEMPO_MS = 15000;
// El archivo ronda los 350 KB y crece una fila al día. El tope deja sitio de sobra para años y
// corta en seco si algún día esa dirección devuelve otra cosa mucho más grande.
const MAX_BYTES = 8 * 1024 * 1024;

// Baja el Excel del Banco Central. No lleva lista de hosts porque no hay URL de nadie de por
// medio: la dirección está escrita aquí y no depende de nada que mande el usuario.
async function bajarTasa() {
  const corte = new AbortController();
  const reloj = setTimeout(() => corte.abort(), TIEMPO_MS);
  let r;
  try {
    r = await fetch(URL_BCRD, {
      signal: corte.signal,
      redirect: 'follow',
      headers: { 'User-Agent': 'catalogo-tasa/1.0', Accept: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' },
    });
  } finally { clearTimeout(reloj); }
  if (!r.ok) throw new Error(`BCRD_${r.status}`);
  const declarado = Number(r.headers.get('content-length'));
  if (Number.isFinite(declarado) && declarado > MAX_BYTES) throw new Error('BCRD_DEMASIADO_GRANDE');
  const bytes = Buffer.from(await r.arrayBuffer());
  if (bytes.length > MAX_BYTES) throw new Error('BCRD_DEMASIADO_GRANDE');
  return tasaDeXlsx(bytes);
}

// La tasa que vale ahora mismo: la guardada si está fresca, si no una nueva, y si el Banco
// Central falla, la guardada aunque esté vieja. Devuelve null solo cuando no hay ninguna.
//
// Nunca lanza: una tasa que no se pudo conseguir es un caso normal del importador, no un error
// que deba tumbar la importación entera.
async function tasaVigente({ forzar = false } = {}) {
  let guardada = null;
  try { guardada = await kvGet(TASA_KEY); } catch { /* sin base, se intenta bajarla igual */ }
  if (!forzar && !hayQueRefrescar(guardada)) return describirTasa(guardada, hoyEnRD());

  try {
    const fresca = await bajarTasa();
    const nueva = { ...fresca, consultada: Date.now() };
    try { await kvSet(TASA_KEY, nueva); } catch { /* sirve igual para esta petición */ }
    return describirTasa(nueva, hoyEnRD());
  } catch (e) {
    console.error('tasa del BCRD', e && e.message);
    // Se marca el intento para no machacar al Banco Central cada vez que alguien importe
    // mientras su servidor esté caído, pero se conserva la tasa y su fecha.
    if (guardada && guardada.fecha) {
      try { await kvSet(TASA_KEY, { ...guardada, consultada: Date.now() }); } catch { /* da igual */ }
    }
    return describirTasa(guardada, hoyEnRD());
  }
}

module.exports = async function tasa(req, res) {
  if (req.method !== 'GET') return res.status(405).json({ error: 'METHOD_NOT_ALLOWED' });
  const actual = await tasaVigente();
  if (!actual) return res.status(503).json({ error: 'SIN_TASA', message: 'No pude conseguir la tasa del Banco Central.' });
  // Es un dato público y el mismo para todo el mundo: puede cachearse en el borde un rato.
  res.setHeader('Cache-Control', 'public, max-age=900, s-maxage=1800');
  return res.status(200).json({ ok: true, tasa: actual });
};

module.exports.tasaVigente = tasaVigente;
module.exports.bajarTasa = bajarTasa;
module.exports.MAX_BYTES = MAX_BYTES;
