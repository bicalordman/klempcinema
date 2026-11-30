export interface AppConfig {
  nodeEnv: string;
  port: number;
  databaseUrl: string;
  jwtSecret: string;
  jwtTtlSeconds: number;
  qdrantUrl: string;
  qdrantApiKey?: string;
  qdrantCollection: string;
  corsOrigins: string[];
  allowRegistration: boolean;
  enableScheduler: boolean;
  newsRssFeeds: string[];
  telegramBotToken?: string;
  cookieSecure: boolean;
  throttleDisabled: boolean;
}

export const APP_CONFIG = Symbol('APP_CONFIG');

function bool(value: string | undefined, fallback: boolean): boolean {
  if (value === undefined || value === '') return fallback;
  return ['1', 'true', 'yes', 'on'].includes(value.toLowerCase());
}

function list(value: string | undefined): string[] {
  return (value ?? '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
}

export function loadConfig(env: NodeJS.ProcessEnv = process.env): AppConfig {
  const problems: string[] = [];
  const databaseUrl = env.DATABASE_URL ?? '';
  if (!databaseUrl) problems.push('DATABASE_URL is required');

  const jwtSecret = env.JWT_SECRET ?? '';
  if (jwtSecret.length < 32) problems.push('JWT_SECRET is required and must be at least 32 characters');

  const port = Number(env.PORT ?? 4000);
  if (!Number.isInteger(port) || port < 1 || port > 65535) problems.push('PORT must be a valid port');

  const jwtTtlSeconds = Number(env.JWT_TTL_SECONDS ?? 28800);
  if (!Number.isInteger(jwtTtlSeconds) || jwtTtlSeconds < 60) problems.push('JWT_TTL_SECONDS must be >= 60');

  const newsRssFeeds = list(env.NEWS_RSS_FEEDS);
  for (const feed of newsRssFeeds) {
    try {
      const url = new URL(feed);
      if (!['https:', 'http:'].includes(url.protocol)) problems.push(`NEWS_RSS_FEEDS entry has bad protocol: ${feed}`);
    } catch {
      problems.push(`NEWS_RSS_FEEDS entry is not a URL: ${feed}`);
    }
  }

  if (problems.length > 0) {
    throw new Error(`Invalid configuration: ${problems.join('; ')}`);
  }

  const nodeEnv = env.NODE_ENV ?? 'development';
  return {
    nodeEnv,
    port,
    databaseUrl,
    jwtSecret,
    jwtTtlSeconds,
    qdrantUrl: env.QDRANT_URL || 'http://localhost:6333',
    qdrantApiKey: env.QDRANT_API_KEY || undefined,
    qdrantCollection: env.QDRANT_COLLECTION || 'tm_memory',
    corsOrigins: list(env.CORS_ORIGINS),
    allowRegistration: bool(env.ALLOW_REGISTRATION, true),
    enableScheduler: bool(env.ENABLE_SCHEDULER, false),
    newsRssFeeds,
    telegramBotToken: env.TELEGRAM_BOT_TOKEN || undefined,
    cookieSecure: bool(env.COOKIE_SECURE, nodeEnv === 'production'),
    throttleDisabled: bool(env.THROTTLE_DISABLED, false) && nodeEnv === 'test',
  };
}
