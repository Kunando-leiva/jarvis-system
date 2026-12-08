import crypto from 'node:crypto';

export function isValidMetaWebhookSignature(rawBody, signatureHeader, appSecret) {
  if (!Buffer.isBuffer(rawBody) || !appSecret || typeof signatureHeader !== 'string') {
    return false;
  }

  const match = /^sha256=([a-f0-9]{64})$/i.exec(signatureHeader.trim());
  if (!match) return false;

  const expected = crypto.createHmac('sha256', appSecret).update(rawBody).digest();
  const received = Buffer.from(match[1], 'hex');
  return received.length === expected.length && crypto.timingSafeEqual(received, expected);
}

export function requireMetaWebhookSignature(req, res, next) {
  const appSecret = process.env.META_APP_SECRET;
  if (!appSecret) {
    return res.status(503).json({
      success: false,
      error: 'Webhook de Meta deshabilitado: falta configurar META_APP_SECRET'
    });
  }

  const signature = req.get?.('x-hub-signature-256') || req.headers?.['x-hub-signature-256'];
  if (!isValidMetaWebhookSignature(req.rawBody, signature, appSecret)) {
    return res.status(401).json({ success: false, error: 'Firma de webhook inválida' });
  }

  return next();
}
