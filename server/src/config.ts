import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

function findProjectRoot(startDir: string): string {
  let dir = startDir;
  while (true) {
    if (fs.existsSync(path.join(dir, 'package.json'))) {
      return dir;
    }
    const parent = path.dirname(dir);
    if (parent === dir) {
      return path.resolve(startDir, '..');
    }
    dir = parent;
  }
}

export const PROJECT_ROOT = findProjectRoot(__dirname);

dotenv.config({ path: path.join(PROJECT_ROOT, '.env') });

export interface AppConfig {
  port: number;
  host: string;
  corsOrigins: string[];
  dataFile: string;
  liveGeminiEnabled: boolean;
  geminiApiKeyConfigured: boolean;
  geminiApiKey: string;
  geminiModel: string;
  maxUploadBytes: number;
  maxInputChars: number;
  requestTimeoutMs: number;
}

export function isHostedEnvironment(): boolean {
  return (
    process.env.NODE_ENV === 'production' ||
    Boolean(process.env.RAILWAY_ENVIRONMENT || process.env.RAILWAY_PROJECT_ID)
  );
}

export function loadConfig(overrides: Partial<AppConfig> = {}): AppConfig {
  const port = Number(process.env.PORT || 3001);
  const hosted = isHostedEnvironment();
  const rawHost = (process.env.HOST || '').trim();
  const host =
    rawHost === '0.0.0.0' || rawHost === '127.0.0.1' || rawHost === 'localhost'
      ? rawHost
      : hosted
        ? '0.0.0.0'
        : '127.0.0.1';
  const corsOrigins = (process.env.CORS_ORIGIN || '')
    .split(',')
    .map((origin) => origin.trim().replace(/\/+$/, ''))
    .filter(Boolean);
  const liveFlag = (process.env.KEEPGOING_LIVE_GEMINI || '').trim().toLowerCase() === 'true';
  const rawKey = (process.env.GEMINI_API_KEY || '').trim();
  const model = (process.env.GEMINI_MODEL || 'gemini-2.5-flash').trim() || 'gemini-2.5-flash';
  const railwayVolumeMount = (process.env.RAILWAY_VOLUME_MOUNT_PATH || '').trim();
  const dataFile = process.env.KEEPGOING_DATA_FILE
    ? path.resolve(process.env.KEEPGOING_DATA_FILE)
    : railwayVolumeMount
      ? path.join(railwayVolumeMount, 'keepgoing.json')
      : path.join(PROJECT_ROOT, 'data', 'keepgoing.json');

  return {
    port: Number.isFinite(port) && port > 0 ? port : 3001,
    host,
    corsOrigins,
    dataFile,
    liveGeminiEnabled: liveFlag && rawKey.length > 0,
    geminiApiKeyConfigured: rawKey.length > 0,
    geminiApiKey: rawKey,
    geminiModel: model,
    maxUploadBytes: 5 * 1024 * 1024, // 5 MB limit for meal images
    maxInputChars: 1500,
    requestTimeoutMs: 15000,
    ...overrides,
  };
}
