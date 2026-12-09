const crypto = require('crypto');
const { kvGet, kvSet, kvSetEx, kvConfigured } = require('../_lib/kv.cjs');
const { AUTH_KEY, TOKEN_TTL_MS, hashPassword, safeEqual, signToken } = require('../_lib/auth.cjs');
const { esperaRestante, registrarFallo, limpiar, mensajeDeEspera, OLVIDO_MS } = require('../_lib/login-rate.cjs');
const { claveDeIntentos } = require('../_lib/claves.cjs');

function clientIp(req) {
  const forwarded = req.headers?.['x-forwarded-for'] || '';
  return String(forwarded).split(',')[0].trim() || req.socket?.remoteAddress || 'unknown';
}
const claveIntentos = (req) => claveDeIntentos(clientIp(req));

module.exports = async function handler(req, res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'POST,OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');
  if (req.method === 'OPTIONS') return res.status(200).end();
  if (req.method !== 'POST') return res.status(405).json({ error: 'METHOD_NOT_ALLOWED' });
  if (!kvConfigured()) return res.status(503).json({ error: 'DB_NOT_CONNECTED', message: 'La base de datos aún no está conectada.' });
  let body = req.body;
  if (typeof body === 'string') { try { body = JSON.parse(body); } catch { body = {}; } }
  body = body || {};
  const { action } = body;
  try {
    // Esta accion es la UNICA que no pide token: la portada la llama al cargar, antes de que
    // nadie haya iniciado sesion, solo para saber si hay que ofrecer "crear cuenta" o "entrar".
    //
    // Por eso devuelve lo minimo. Antes devolvia tambien el correo del administrador, y eso
    // es la mitad de las credenciales regalada a cualquiera que escriba una linea de curl
    // contra la tienda: quien quiera forzar la entrada ya no tiene que adivinar el usuario,
    // solo la contraseña. El panel nunca lo uso —lee `configured` y nada mas—, asi que no
    // estaba pagando por ello ni siquiera una comodidad.
    if (action === 'status') {
      const admin = await kvGet(AUTH_KEY);
      return res.status(200).json({ ok: true, configured: !!admin });
    }

    if (action === 'setup') {
      const existing = await kvGet(AUTH_KEY);
      if (existing) return res.status(409).json({ error: 'ALREADY_SETUP', message: 'Ya existe una cuenta de administrador.' });
      const email = String(body.email || '').trim().toLowerCase();
      const password = String(body.password || '');
      if (!email || !email.includes('@')) return res.status(400).json({ error: 'BAD_EMAIL', message: 'Ingresa un correo válido.' });
      if (password.length < 6) return res.status(400).json({ error: 'BAD_PASSWORD', message: 'La contraseña debe tener al menos 6 caracteres.' });
      const salt = crypto.randomBytes(16).toString('hex');
      const hash = hashPassword(password, salt);
      const secret = crypto.randomBytes(32).toString('hex');
      await kvSet(AUTH_KEY, { email, salt, hash, secret });
      const token = signToken({ email, exp: Date.now() + TOKEN_TTL_MS }, secret);
      return res.status(200).json({ ok: true, token, email });
    }

    if (action === 'login') {
      const admin = await kvGet(AUTH_KEY);
      if (!admin) return res.status(400).json({ error: 'NOT_SETUP', message: 'Aún no se ha creado una cuenta de administrador.' });

      // El freno va antes de comprobar nada: si esta bloqueado, no se prueba la contraseña.
      const clave = claveIntentos(req);
      const ahora = Date.now();
      const intentos = await kvGet(clave);
      const espera = esperaRestante(intentos, ahora);
      if (espera > 0) return res.status(429).json({ error: 'TOO_MANY_ATTEMPTS', message: mensajeDeEspera(espera) });

      const email = String(body.email || '').trim().toLowerCase();
      const password = String(body.password || '');
      const hash = hashPassword(password, admin.salt);
      if (!safeEqual(email, admin.email) || !safeEqual(hash, admin.hash)) {
        const siguiente = registrarFallo(intentos, ahora);
        await kvSetEx(clave, siguiente, Math.ceil(OLVIDO_MS / 1000) + 60);
        const ahoraEspera = esperaRestante(siguiente, ahora);
        if (ahoraEspera > 0) return res.status(429).json({ error: 'TOO_MANY_ATTEMPTS', message: mensajeDeEspera(ahoraEspera) });
        return res.status(401).json({ error: 'INVALID_CREDENTIALS', message: 'Correo o contraseña incorrectos.' });
      }
      await kvSet(clave, limpiar());
      const token = signToken({ email: admin.email, exp: Date.now() + TOKEN_TTL_MS }, admin.secret);
      return res.status(200).json({ ok: true, token, email: admin.email });
    }

    if (action === 'change') {
      const admin = await kvGet(AUTH_KEY);
      if (!admin) return res.status(400).json({ error: 'NOT_SETUP', message: 'No existe una cuenta de administrador.' });
      const currentPassword = String(body.currentPassword || '');
      if (!currentPassword) return res.status(400).json({ error: 'CURRENT_PASSWORD_REQUIRED', message: 'Ingresa tu contraseña actual.' });
      const claveCambio = claveIntentos(req);
      const ahoraCambio = Date.now();
      const intentosCambio = await kvGet(claveCambio);
      const esperaCambio = esperaRestante(intentosCambio, ahoraCambio);
      if (esperaCambio > 0) return res.status(429).json({ error: 'TOO_MANY_ATTEMPTS', message: mensajeDeEspera(esperaCambio) });

      const currentHash = hashPassword(currentPassword, admin.salt);
      if (!safeEqual(currentHash, admin.hash)) {
        await kvSetEx(claveCambio, registrarFallo(intentosCambio, ahoraCambio), Math.ceil(OLVIDO_MS / 1000) + 60);
        return res.status(401).json({ error: 'WRONG_PASSWORD', message: 'La contraseña actual no es correcta.' });
      }
      await kvSet(claveCambio, limpiar());

      const requestedEmail = String(body.newEmail || '').trim().toLowerCase();
      const requestedPassword = String(body.newPassword || '');
      if (requestedEmail && !requestedEmail.includes('@')) return res.status(400).json({ error: 'BAD_EMAIL', message: 'El nuevo correo no es válido.' });
      if (requestedPassword && requestedPassword.length < 6) return res.status(400).json({ error: 'BAD_PASSWORD', message: 'La nueva contraseña debe tener al menos 6 caracteres.' });
      if (!requestedEmail && !requestedPassword) return res.status(400).json({ error: 'NOTHING_TO_CHANGE', message: 'Indica un nuevo correo o una nueva contraseña.' });

      if (requestedEmail) admin.email = requestedEmail;
      if (requestedPassword) {
        const newSalt = crypto.randomBytes(16).toString('hex');
        admin.salt = newSalt;
        admin.hash = hashPassword(requestedPassword, newSalt);
        // Cambiar la contraseña tiene que echar a cualquiera que tenga una sesion
        // abierta: si no se rota el secreto con el que se firman los tokens, un token
        // filtrado sigue entrando hasta que caduque solo, y cambiar la contraseña da
        // una sensacion de seguridad que no es cierta. Al rotarlo mueren TODAS las
        // sesiones, incluida la de este navegador, por eso justo debajo se devuelve
        // un token nuevo y quien hizo el cambio no nota nada.
        admin.secret = crypto.randomBytes(32).toString('hex');
      }
      await kvSet(AUTH_KEY, admin);
      const newToken = signToken({ email: admin.email, exp: Date.now() + TOKEN_TTL_MS }, admin.secret);
      return res.status(200).json({ ok: true, token: newToken, email: admin.email });
    }

    return res.status(400).json({ error: 'BAD_ACTION', message: 'Acción de autenticación no válida.' });
  } catch (e) {
    console.error('auth error', e);
    return res.status(500).json({ error: 'SERVER_ERROR', message: 'No se pudo procesar la solicitud de autenticación.' });
  }
};
