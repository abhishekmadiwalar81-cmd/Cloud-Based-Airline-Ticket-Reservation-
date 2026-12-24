import 'dotenv/config';
import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import path from 'node:path';
import swaggerUi from 'swagger-ui-express';
import { createServer as createViteServer } from 'vite';
import { apiRouter } from './src/server/routes.ts';
import { openApiSpec } from './src/server/openapi.ts';

async function startServer() {
  const app = express();
  const isProd = process.env['NODE_ENV'] === 'production';
  const PORT = Number(process.env['PORT'] || 3000);

  app.set('trust proxy', 1);

  // Security headers tuned to allow AI Studio iframe preview & Swagger UI
  app.use(
    helmet({
      contentSecurityPolicy: false,
      crossOriginEmbedderPolicy: false,
      frameguard: false,
    }),
  );

  // Safe CORS policy (reflect same origin / APP_URL rather than wildcard on auth endpoints)
  app.use(
    cors({
      origin: (origin, cb) => {
        if (!origin) return cb(null, true);
        const appUrl = process.env['APP_URL'];
        if (
          origin.includes('localhost') ||
          origin.includes('127.0.0.1') ||
          origin.endsWith('.run.app') ||
          (appUrl && origin === appUrl)
        ) {
          return cb(null, true);
        }
        return cb(null, false);
      },
      credentials: false,
      allowedHeaders: ['Content-Type', 'Authorization', 'Idempotency-Key'],
    }),
  );

  app.use(express.json({ limit: '1mb' }));

  // OpenAPI JSON spec & interactive Swagger UI
  app.get('/api/openapi.json', (_req, res) => {
    res.json(openApiSpec);
  });
  app.use('/api/docs', swaggerUi.serve, swaggerUi.setup(openApiSpec, { customSiteTitle: 'Meridian Air API Docs' }));

  // Versioned REST API v1
  app.use('/api/v1', apiRouter);

  if (!isProd) {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (req, res, next) => {
      if (req.path.startsWith('/api/')) return next();
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  // Global error handler — never expose internal stack traces in production
  app.use((err: Error, _req: express.Request, res: express.Response, _next: express.NextFunction) => {
    console.error('Unhandled server error:', err);
    res.status(500).json({ error: 'An unexpected server error occurred.', code: 'INTERNAL_ERROR' });
  });

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Meridian Air server listening on http://0.0.0.0:${PORT}`);
    console.log(`Swagger UI available at http://0.0.0.0:${PORT}/api/docs`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
