import crypto from 'node:crypto';

const COOKIE_NAME = 'jarvis_session';
const SESSION_TTL_MS = 12 * 60 * 60 * 1000;
const sessions = new Map();
const attempts = new Map();

function safeEqual(left, right) {
  const a = Buffer.from(String(left || ''), 'utf8');
  const b = Buffer.from(String(right || ''), 'utf8');
  return a.length === b.length && a.length > 0 && crypto.timingSafeEqual(a, b);
}

function readCookie(header = '') {
  const item = header.split(';').map(part => part.trim()).find(part => part.startsWith(COOKIE_NAME + '='));
  if (!item) return null;
  try {
    return decodeURIComponent(item.slice(COOKIE_NAME.length + 1));
  } catch {
    return null;
  }
}

export function authenticateCookie(header) {
  const token = readCookie(header);
  if (!token) return null;
  const session = sessions.get(token);
  if (!session) return null;
  if (session.expiresAt <= Date.now()) {
    sessions.delete(token);
    return null;
  }
  session.expiresAt = Date.now() + SESSION_TTL_MS;
  return { userId: 'admin', role: 'admin' };
}

export function requireAuth(req, res, next) {
  const identity = authenticateCookie(req.headers.cookie);
  if (!identity) return res.status(401).json({ success: false, error: 'Sesión no válida o expirada' });
  req.auth = identity;
  next();
}

export function registerAuthRoutes(app) {
  app.post('/api/auth/login', (req, res) => {
    const configuredPassword = process.env.JARVIS_ADMIN_PASSWORD;
    if (!configuredPassword) {
      return res.status(503).json({ success: false, error: 'Falta configurar JARVIS_ADMIN_PASSWORD en el entorno del servidor' });
    }

    const ip = req.ip || req.socket?.remoteAddress || 'unknown';
    const now = Date.now();

    // Limpiar entradas vencidas para evitar crecimiento indefinido de los mapas en memoria.
    for (const [token, session] of sessions) {
      if (session.expiresAt <= now) sessions.delete(token);
    }
    for (const [address, entry] of attempts) {
      if (entry.resetAt <= now) attempts.delete(address);
    }
    const attempt = attempts.get(ip) || { count: 0, resetAt: now + 15 * 60 * 1000 };
    if (attempt.resetAt <= now) {
      attempt.count = 0;
      attempt.resetAt = now + 15 * 60 * 1000;
    }
    if (attempt.count >= 10) {
      return res.status(429).json({ success: false, error: 'Demasiados intentos. Esperá 15 minutos.' });
    }

    if (!safeEqual(req.body?.password, configuredPassword)) {
      attempt.count += 1;
      attempts.set(ip, attempt);
      return res.status(401).json({ success: false, error: 'Credenciales incorrectas' });
    }

    attempts.delete(ip);
    const token = crypto.randomBytes(32).toString('base64url');
    sessions.set(token, { expiresAt: now + SESSION_TTL_MS });
    const secure = process.env.NODE_ENV === 'production' ? '; Secure' : '';
    res.setHeader('Set-Cookie', `${COOKIE_NAME}=${encodeURIComponent(token)}; HttpOnly; SameSite=Strict; Path=/; Max-Age=${Math.floor(SESSION_TTL_MS / 1000)}${secure}`);
    res.json({ success: true, user: { userId: 'admin', role: 'admin' } });
  });

  app.get('/api/auth/session', (req, res) => {
    const identity = authenticateCookie(req.headers.cookie);
    if (!identity) return res.status(401).json({ authenticated: false });
    res.json({ authenticated: true, user: identity });
  });

  app.post('/api/auth/logout', (req, res) => {
    const token = readCookie(req.headers.cookie);
    if (token) sessions.delete(token);
    res.setHeader('Set-Cookie', `${COOKIE_NAME}=; HttpOnly; SameSite=Strict; Path=/; Max-Age=0${process.env.NODE_ENV === 'production' ? '; Secure' : ''}`);
    res.json({ success: true });
  });
}

export function requireSocketAuth(socket, next) {
  const identity = authenticateCookie(socket.handshake.headers.cookie);
  if (!identity) return next(new Error('unauthorized'));
  socket.data.auth = identity;
  next();
}
