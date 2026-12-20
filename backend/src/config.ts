import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

function int(name: string, fallback: number) {
  const v = Number(process.env[name]);
  return Number.isFinite(v) && v > 0 ? v : fallback;
}

/**
 * Server-side configuration. Secrets are read from the environment only
 * (backend/.env, loaded with --env-file) and are never sent to clients.
 */
export const config = {
  root,
  port: int('PORT', 4400),
  host: process.env.HOST || '127.0.0.1',
  production: process.env.NODE_ENV === 'production',
  appOrigin: process.env.APP_ORIGIN || 'http://localhost:3400',
  dataDir: process.env.DATA_DIR || path.join(root, 'data'),
  uploadsDir: process.env.UPLOADS_DIR || path.join(root, 'uploads'),
  maxUploadBytes: int('MAX_UPLOAD_MB', 15) * 1024 * 1024,
  bgConcurrency: int('BG_CONCURRENCY', 2),
  photoroomTimeoutMs: int('PHOTOROOM_TIMEOUT_MS', 60_000),
  sessionDays: 30,
  /**
   * Paid try-on guards (FASHN bills per generated image). Defaults keep every run at 1 credit:
   * tryon-max, balanced mode, 1k, one image. Budgets are enforced server-side before any request is sent.
   */
  fashn: {
    model: (process.env.FASHN_MODEL || 'tryon-max') as 'tryon-max' | 'tryon-v1.6',
    generationMode: (process.env.FASHN_GENERATION_MODE || 'balanced') as 'fast' | 'balanced' | 'quality',
    resolution: (process.env.FASHN_RESOLUTION || '1k') as '1k' | '2k' | '4k',
    /** Max credits per user per day (UTC). */
    dailyCreditsPerUser: int('FASHN_DAILY_CREDITS_PER_USER', 10),
    /** Hard cap across all users and time; set to your purchased balance. 0 disables the cap. */
    totalCreditBudget: Number.isFinite(Number(process.env.FASHN_TOTAL_CREDIT_BUDGET)) ? Number(process.env.FASHN_TOTAL_CREDIT_BUDGET || 100) : 100,
    pollIntervalMs: int('FASHN_POLL_INTERVAL_MS', 4000),
    timeoutMs: int('FASHN_TIMEOUT_MS', 300_000),
  },
  mail: {
    /** Without an email provider, reset links are only printed to the server console in development. */
    devConsole: process.env.NODE_ENV !== 'production',
  },
};

/** Accessors so keys are read lazily (tests may set them) and never logged. */
export const secrets = {
  photoroomKey: () => process.env.PHOTOROOM_API_KEY?.trim() || '',
  fashnKey: () => process.env.FASHN_API_KEY?.trim() || '',
};
