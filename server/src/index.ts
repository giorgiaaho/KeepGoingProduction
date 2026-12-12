import fs from 'node:fs';
import path from 'node:path';
import express from 'express';
import { loadConfig, PROJECT_ROOT, type AppConfig } from './config.js';
import { JsonFileStore } from './storage.js';
import { createApiRouter } from './routes/api.js';

export function createApp(overrides: Partial<AppConfig> = {}): {
  app: express.Express;
  config: AppConfig;
  store: JsonFileStore;
} {
  const config = loadConfig(overrides);
  const store = new JsonFileStore(config.dataFile);
  const app = express();

  app.disable('x-powered-by');
  app.use(express.json({ limit: '256kb' }));
  app.use('/api', createApiRouter(config, store));

  const distDir = path.join(PROJECT_ROOT, 'dist');
  if (process.env.NODE_ENV === 'production' && fs.existsSync(distDir)) {
    app.use(express.static(distDir));
    app.get(/^(?!\/api\/).*/, (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  return { app, config, store };
}

const isEntrypoint =
  process.argv[1] && path.resolve(process.argv[1]) === path.resolve(new URL(import.meta.url).pathname);

if (isEntrypoint) {
  const { app, config } = createApp();
  app.listen(config.port, config.host, () => {
    const modeLabel = config.liveGeminiEnabled
      ? `optional live Gemini enabled (${config.geminiModel})`
      : 'Demo mode default (no Gemini calls)';
    console.log(`KeepGoing server listening at http://${config.host}:${config.port} — ${modeLabel}`);
    console.log(`Local JSON data file: ${config.dataFile}`);
  });
}
