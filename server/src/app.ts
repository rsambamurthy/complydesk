import express from 'express';
import cookieParser from 'cookie-parser';
import { csrfGuard, errorHandler, healthHandler, noStore, securityHeaders } from '@integrata/server-kit';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { existsSync } from 'node:fs';
import { HttpError, env, logger, pool } from './lib/core.js';
import { apiLimit } from './lib/rateLimits.js';
import { requireStaff, requireWritable } from './auth/session.js';
import { platformRouter } from './routes/platform.js';
import { meetingsRouter } from './routes/meetings.js';
import { filesRouter } from './routes/files.js';
import { authRouter } from './routes/auth.js';
import { clientsRouter } from './routes/clients.js';
import { obligationsRouter } from './routes/obligations.js';
import { adminRouter } from './routes/admin.js';
import { importRouter } from './routes/import.js';
import { extractRouter } from './routes/extract.js';
import { helpRouter } from './routes/help.js';
import { registersRouter } from './routes/registers.js';
import { billingRouter } from './routes/billing.js';
import { teamRouter } from './routes/team.js';
import { platformRegRouter, regulatoryRouter } from './routes/regulatory.js';
import { extRouter, extTokensRouter, extDownload } from './routes/ext.js';
import { watchRouter } from './routes/watch.js';
import { requireExtension } from './auth/session.js';
import { subscriptionRouter, razorpayWebhook } from './routes/subscription.js';
import { v1Router } from './routes/v1.js';
import { integrationsRouter } from './routes/integrations.js';

export function createApp() {
  const app = express();
  app.set('trust proxy', true);
  app.use(securityHeaders({ extra: {
    // Razorpay Checkout (Plan & payment) loads its script and opens its own frame.
    'script-src': ['https://checkout.razorpay.com'], 'frame-src': ['https://api.razorpay.com', 'https://checkout.razorpay.com'],
    'connect-src': ['https://lumberjack.razorpay.com', 'https://api.razorpay.com'],
  } }));
  // Razorpay calls this server-to-server: raw body for the signature, before the JSON parser and the CSRF check.
  app.post('/api/razorpay/webhook', ...razorpayWebhook);
  app.use(express.json({ limit: '1mb' }));
  app.use(cookieParser());

  app.get('/api/health', healthHandler({ check: () => pool.query('SELECT 1') }));
  // No caching of API answers; CSRF: every write must come from our own page (fetch sets X-Requested-With; forms can't).
  app.use('/api', apiLimit, noStore, csrfGuard());
  app.use('/api/v1', v1Router);
  app.use('/api/admin/integrations', requireStaff, requireWritable, integrationsRouter);
  app.use('/api/auth', authRouter);
  app.use('/api/platform/reg-updates', requireStaff, platformRegRouter);
  app.use('/api/platform/watch', requireStaff, watchRouter);
  app.use('/api/platform', requireStaff, platformRouter);
  app.use('/api/clients', requireStaff, requireWritable, clientsRouter);
  app.use('/api/obligations', requireStaff, requireWritable, obligationsRouter);
  app.use('/api/import', requireStaff, requireWritable, importRouter);
  app.use('/api/meetings', requireStaff, requireWritable, meetingsRouter);
  app.use('/api/files', requireStaff, requireWritable, filesRouter);
  // The browser extension calls from its own origin with a Bearer token (no cookies): reads, plus filing status and MCA master data (POST).
  app.use('/api/ext', (req, res, next) => {
    const origin = req.get('origin') ?? '';
    if (origin.startsWith('chrome-extension://') || (!env.isProd && /^http:\/\/localhost(:\d+)?$/.test(origin))) {
      res.setHeader('Access-Control-Allow-Origin', origin);
      res.setHeader('Access-Control-Allow-Headers', 'Authorization, Content-Type, X-Requested-With');
      res.setHeader('Access-Control-Allow-Methods', 'GET, POST');
      res.setHeader('Cross-Origin-Resource-Policy', 'cross-origin');
      res.setHeader('Vary', 'Origin');
    }
    if (req.method === 'OPTIONS') return res.sendStatus(204);
    next();
  }, requireExtension, extRouter);
  app.use('/api/auth/extension-tokens', requireStaff, extTokensRouter);
  app.get('/api/extension.zip', ...extDownload);
  // Help works in a read-only workspace too (asking logs a question, it changes no records).
  app.use('/api/help', requireStaff, helpRouter);
  // Plan & payment works in a read-only (lapsed) workspace too — that is how it gets renewed.
  app.use('/api/subscription', requireStaff, subscriptionRouter);
  app.use('/api/regulatory', requireStaff, requireWritable, regulatoryRouter);
  app.use('/api/team', requireStaff, requireWritable, teamRouter);
  app.use('/api/billing', requireStaff, requireWritable, billingRouter);
  app.use('/api/registers', requireStaff, requireWritable, registersRouter);
  app.use('/api/extract', requireStaff, requireWritable, extractRouter);
  app.use('/api/admin', requireStaff, requireWritable, adminRouter);
  app.use('/api', (_req, _res, next) => next(new HttpError(404, 'No such API')));

  // The built web app (production: one container serves both).
  const webDist = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../web/dist');
  if (existsSync(webDist)) {
    app.use(express.static(webDist, { index: false }));
    // Public sample XBRL files for MCA's software vendor list (web/public/samples).
    app.get(['/samples', '/samples/'], (_req, res) => res.sendFile(path.join(webDist, 'samples', 'index.html')));
    app.get('*', (_req, res) => res.sendFile(path.join(webDist, 'index.html')));
  }

  app.use(errorHandler({ logger, map: (err) => ((err as { code?: string })?.code === '23505' ? new HttpError(409, 'This already exists') : undefined) }));
  return app;
}
