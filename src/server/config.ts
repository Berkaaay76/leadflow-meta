import { z } from 'zod';

/**
 * Zentrale, validierte Konfiguration.
 *
 * Alle Werte kommen aus Umgebungsvariablen (lokal über `.env`, in Docker über
 * `env_file`). Zugangsdaten stehen nie im Code. Die Meta-Zugangsdaten sind bewusst
 * optional: Der Dienst startet auch ohne sie und meldet dann sichtbar, was fehlt,
 * statt still abzustürzen.
 */

/** Leere Strings aus `.env` (`KEY=`) werden wie "nicht gesetzt" behandelt. */
const optionalString = z.preprocess(
  (value) => (typeof value === 'string' && value.trim() === '' ? undefined : value),
  z.string().trim().optional(),
);

const envSchema = z
  .object({
    NODE_ENV: z.enum(['development', 'production', 'test']).default('development'),
    HOST: z.string().default('0.0.0.0'),
    PORT: z.coerce.number().int().min(1).max(65535).default(3000),
    LOG_LEVEL: z.enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace']).default('info'),

    DATABASE_PATH: z.string().default('./data/leadflow.sqlite'),
    CAMPAIGNS_CONFIG_PATH: z.string().default('./config/campaigns.json'),

    META_APP_ID: z.preprocess(
      (value) => (typeof value === 'string' && value.trim() === '' ? undefined : value),
      z.string().trim().regex(/^\d+$/, 'muss die numerische App-ID sein').optional(),
    ),
    META_APP_SECRET: optionalString,
    META_VERIFY_TOKEN: optionalString,
    META_PAGE_ACCESS_TOKEN: optionalString,
    META_GRAPH_API_VERSION: z
      .string()
      .regex(/^v\d+\.\d+$/, 'Format muss z. B. "v27.0" sein')
      .default('v27.0'),

    DASHBOARD_USER: optionalString,
    DASHBOARD_PASSWORD: optionalString,
  })
  .refine((env) => Boolean(env.DASHBOARD_USER) === Boolean(env.DASHBOARD_PASSWORD), {
    message: 'DASHBOARD_USER und DASHBOARD_PASSWORD müssen gemeinsam gesetzt werden',
    path: ['DASHBOARD_PASSWORD'],
  });

export interface AppConfig {
  env: 'development' | 'production' | 'test';
  host: string;
  port: number;
  logLevel: 'fatal' | 'error' | 'warn' | 'info' | 'debug' | 'trace';
  databasePath: string;
  campaignsConfigPath: string;
  meta: {
    /** Optional, aber empfohlen: nötig für Token-Prüfung (debug_token) und Token-Tausch. */
    appId: string | undefined;
    appSecret: string | undefined;
    verifyToken: string | undefined;
    pageAccessToken: string | undefined;
    graphApiVersion: string;
  };
  dashboardAuth: { user: string; password: string } | undefined;
}

export class ConfigError extends Error {
  constructor(public readonly issues: string[]) {
    super(`Ungültige Konfiguration:\n${issues.map((issue) => `  - ${issue}`).join('\n')}`);
    this.name = 'ConfigError';
  }
}

export function loadConfig(env: NodeJS.ProcessEnv = process.env): AppConfig {
  const result = envSchema.safeParse(env);

  if (!result.success) {
    throw new ConfigError(
      result.error.issues.map((issue) => `${issue.path.join('.') || 'env'}: ${issue.message}`),
    );
  }

  const parsed = result.data;

  return {
    env: parsed.NODE_ENV,
    host: parsed.HOST,
    port: parsed.PORT,
    logLevel: parsed.LOG_LEVEL,
    databasePath: parsed.DATABASE_PATH,
    campaignsConfigPath: parsed.CAMPAIGNS_CONFIG_PATH,
    meta: {
      appId: parsed.META_APP_ID,
      appSecret: parsed.META_APP_SECRET,
      verifyToken: parsed.META_VERIFY_TOKEN,
      pageAccessToken: parsed.META_PAGE_ACCESS_TOKEN,
      graphApiVersion: parsed.META_GRAPH_API_VERSION,
    },
    dashboardAuth:
      parsed.DASHBOARD_USER && parsed.DASHBOARD_PASSWORD
        ? { user: parsed.DASHBOARD_USER, password: parsed.DASHBOARD_PASSWORD }
        : undefined,
  };
}

/** Welche Meta-Zugangsdaten fehlen? Wird im Health-Check und später im Dashboard angezeigt. */
export function missingMetaSettings(config: AppConfig): string[] {
  const missing: string[] = [];
  if (!config.meta.appSecret) missing.push('META_APP_SECRET');
  if (!config.meta.verifyToken) missing.push('META_VERIFY_TOKEN');
  if (!config.meta.pageAccessToken) missing.push('META_PAGE_ACCESS_TOKEN');
  return missing;
}
