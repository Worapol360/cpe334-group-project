import { existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';
import { validateSessionConfig } from './domain/auth.js';
import {
  ANONYMOUS_ANALYSIS_MIN_RESPONSES,
  resolveAnonymousMinResponses,
} from './domain/analysis.js';

export { ANONYMOUS_ANALYSIS_MIN_RESPONSES, validateSessionConfig };

const serverRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const envFile = path.join(serverRoot, '.env');
if (existsSync(envFile)) {
  dotenv.config({ path: envFile });
}

function readInt(name, fallback) {
  const raw = process.env[name];
  if (raw === undefined || raw === '') return fallback;
  const value = Number.parseInt(raw, 10);
  if (Number.isNaN(value)) throw new Error(`${name} must be an integer, got "${raw}"`);
  return value;
}

function readBool(name, fallback) {
  const raw = process.env[name];
  if (raw === undefined || raw === '') return fallback;
  return raw === 'true';
}

export const config = {
  appEnv: process.env.APP_ENV || 'development',
  port: readInt('PORT', 8080),
  logLevel: process.env.LOG_LEVEL || 'info',
  appVersion: process.env.APP_VERSION || 'dev',
  corsAllowedOrigins: (process.env.CORS_ALLOWED_ORIGINS || '')
    .split(',')
    .map((entry) => entry.trim())
    .filter(Boolean),
  sessionIdleMinutes: readInt('SESSION_IDLE_MINUTES', 30),
  sessionAbsoluteMinutes: readInt('SESSION_ABSOLUTE_MINUTES', 480),
  sessionTtlMinutes: readInt('SESSION_TTL_MINUTES', 60), // deprecated (CHG-03)
  cookieSecure: readBool('COOKIE_SECURE', false),
  anonymousAnalysisMinResponses: resolveAnonymousMinResponses(
    process.env.ANONYMOUS_ANALYSIS_MIN_RESPONSES,
  ),
  databaseUrl: process.env.DATABASE_URL,
  databaseUrlTest: process.env.DATABASE_URL_TEST,
  seedPassword: process.env.SEED_PASSWORD || process.env.DEMO_USER_PASSWORD,
};

// Validate session policy configuration at startup
validateSessionConfig(config);

export const serverRootDir = serverRoot;
