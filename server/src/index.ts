import fs from 'node:fs';
import path from 'node:path';
import express from 'express';
import { isHostedEnvironment, loadConfig, PROJECT_ROOT, type AppConfig } from './config.js';
import { JsonFileStore } from './storage.js';
import { createApiRouter } from './routes/api.js';

function isCorsOriginAllowed(origin: string, config: AppConfig): boolean {
  const normalized = origin.replace(/\/+$/, '');
  if (config.corsOrigins.includes('*') || config.corsOrigins.includes(normalized)) {
    return true;
  }
  if (
    config.corsOrigins.length === 0 &&
    isHostedEnvironment() &&
    /^https:\/\/[a-z0-9-]+\.vercel\.app$/i.test(normalized)
  ) {
    return true;
  }
  return false;
}

export function createApp(overrides: Partial<AppConfig> = {}): {
  app: express.Express;
  config: AppConfig;
  store: JsonFileStore;
} {
  const config = loadConfig(overrides);
  const store = new JsonFileStore(config.dataFile);
  const app = express();

  app.disable('x-powered-by');
  app.use('/api', (req, res, next) => {
    const origin = req.headers.origin;
    if (origin && isCorsOriginAllowed(origin, config)) {
      res.setHeader('Access-Control-Allow-Origin', origin);
      res.setHeader('Vary', 'Origin');
      res.setHeader('Access-Control-Allow-Methods', 'GET,POST,PATCH,DELETE,OPTIONS');
      res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
    }
    if (req.method === 'OPTIONS') {
      res.status(204).end();
      return;
    }
    next();
  });
  app.use(express.json({ limit: '256kb' }));
  app.use('/api', createApiRouter(config, store));

  const distDir = path.join(PROJECT_ROOT, 'dist');
  if (isHostedEnvironment() && fs.existsSync(distDir)) {
    app.use(
      express.static(distDir, {
        setHeaders: (res, filePath) => {
          if (filePath.endsWith('index.html')) {
            res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
          }
        },
      })
    );
    app.get(/^(?!\/api\/).*/, (_req, res) => {
      res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  return { app, config, store };
}

const isEntrypoint =
  process.argv[1] && path.resolve(process.argv[1]) === path.resolve(new URL(import.meta.url).pathname);

if (isEntrypoint) {
  const { app, config } = createApp();
  const server = app.listen(config.port, config.host, () => {
    const modeLabel = config.liveDeepSeekEnabled
      ? `live DeepSeek AI enabled (${config.deepSeekModel})`
      : config.liveGeminiEnabled
        ? `optional live Gemini enabled (${config.geminiModel})`
        : 'Demo mode default (no external AI calls)';
    console.log(`KeepGoing server listening at http://${config.host}:${config.port} — ${modeLabel}`);
    console.log(`Local JSON data file: ${config.dataFile}`);
  });

  const shutdown = () => {
    server.close(() => process.exit(0));
    server.closeIdleConnections?.();
    setTimeout(() => process.exit(0), 3000).unref();
  };
  process.on('SIGTERM', shutdown);
  process.on('SIGINT', shutdown);
}
