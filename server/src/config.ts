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
  liveDeepSeekEnabled: boolean;
  deepSeekApiKeyConfigured: boolean;
  deepSeekApiKey: string;
  deepSeekModel: string;
  deepSeekBaseUrl: string;
  liveGeminiEnabled: boolean;
  geminiApiKeyConfigured: boolean;
  geminiApiKey: string;
  geminiModel: string;
  maxUploadBytes: number;
  maxInputChars: number;
  requestTimeoutMs: number;
}

export function isHostedEnvironment(): boolean {
  return process.env.NODE_ENV === 'production' || process.env.RENDER === 'true';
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
  const liveDeepSeekFlag =
    (process.env.KEEPGOING_LIVE_DEEPSEEK || '').trim().toLowerCase() === 'true';
  const rawDeepSeekKey = (process.env.DEEPSEEK_API_KEY || '').trim();
  const deepSeekModel = (process.env.DEEPSEEK_MODEL || 'deepseek-chat').trim() || 'deepseek-chat';
  const deepSeekBaseUrl =
    (process.env.DEEPSEEK_BASE_URL || 'https://api.deepseek.com').trim() ||
    'https://api.deepseek.com';

  const liveFlag = (process.env.KEEPGOING_LIVE_GEMINI || '').trim().toLowerCase() === 'true';
  const rawKey = (process.env.GEMINI_API_KEY || '').trim();
  const model = (process.env.GEMINI_MODEL || 'gemini-2.5-flash').trim() || 'gemini-2.5-flash';
  const dataFile = process.env.KEEPGOING_DATA_FILE
    ? path.resolve(process.env.KEEPGOING_DATA_FILE)
    : path.join(PROJECT_ROOT, 'data', 'keepgoing.json');

  return {
    port: Number.isFinite(port) && port > 0 ? port : 3001,
    host,
    corsOrigins,
    dataFile,
    liveDeepSeekEnabled: liveDeepSeekFlag && rawDeepSeekKey.length > 0,
    deepSeekApiKeyConfigured: rawDeepSeekKey.length > 0,
    deepSeekApiKey: rawDeepSeekKey,
    deepSeekModel,
    deepSeekBaseUrl,
    liveGeminiEnabled: liveFlag && rawKey.length > 0,
    geminiApiKeyConfigured: rawKey.length > 0,
    geminiApiKey: rawKey,
    geminiModel: model,
    maxUploadBytes: 5 * 1024 * 1024, // 5 MB limit for meal images
    maxInputChars: 1500,
    requestTimeoutMs: 20000,
    ...overrides,
  };
}
