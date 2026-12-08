// backend/src/routes/index.js
// 🎯 CENTRALIZA TODAS LAS RUTAS

import express from 'express';
import agentRoutes from './agentRoutes.js';
import whatsappRoutes from './whatsappRoutes.js';
import metricsRoutes from './metricsRoutes.js';
import webhookRoutes from './webhookRoutes.js';
import publishRoutes from './publishRoutes.js';
import memoryRoutes from './memoryRoutes.js';
import reasoningRoutes from './reasoningRoutes.js';
import { requireAuth } from '../middleware/auth.js';

const router = express.Router();

// Los webhooks públicos se validan por sus propios mecanismos.
router.use('/', webhookRoutes);

// Los medios se resuelven en app.js y exigen firma HMAC temporal, no cookie de navegador.
router.use((req, res, next) => {
  if (req.path.startsWith('/media/')) return next('router');
  next();
});

// Todo lo demás requiere una sesión de administrador validada por el servidor.
router.use(requireAuth);
router.use('/', agentRoutes);
router.use('/', whatsappRoutes);
router.use('/', metricsRoutes);
router.use('/', publishRoutes);
router.use('/', memoryRoutes);
router.use('/api', reasoningRoutes);

export default router;