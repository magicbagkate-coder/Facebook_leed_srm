import 'dotenv/config';

type AppConfig = {
  port: number;
  sitniksApiKey: string;
  // A separate key (and a separate queue of requests) for the background statistics; without it the main key is used
  sitniksStatsApiKey?: string;
  // Requests to Sitniks go through this proxy (http://user:password@host:port), which gives them their own request limit
  sitniksProxyUrl?: string;
  sitniksStatsProxyUrl?: string;
  webhookToken: string;
  sitniksBaseUrl: string;
  dryRun: boolean;
  instagramDryRun: boolean;
  pollIntervalMs: number;
  requestTimeoutMs: number;
  rateLimitPauseMs: number;
  requestGapMs: number;
  // How long background requests stay quiet after the urgent jobs were refused with 429
  backgroundYieldMs: number;
  // The gap between requests of the background statistics, slower than for the urgent jobs
  statsRequestGapMs: number;
  telegramBotToken?: string;
  telegramChatId?: string;
  // The group for alerts; without it alerts go to telegramChatId
  telegramAlertChatId?: string;
  statsFile: string;
  assignmentsFile: string;
  // What the statistics already know about the newest message of each chat, so a restart does not read every chat again
  statsCacheFile: string;
  // False stops the statistics and the manager watcher, so only the urgent chat moving uses Sitniks
  backgroundChecksEnabled: boolean;
};

const DEFAULT_PORT = 5000;
const POLL_INTERVAL_MS = 30_000;
const REQUEST_TIMEOUT_MS = 20_000;
// Chat endpoints allow 10 requests per 10 seconds; keep a safe gap between all requests
const REQUEST_GAP_MS = 1_500;
// The statistics and the manager watcher are slow background jobs: one request every 4 seconds is enough for them
const STATS_REQUEST_GAP_MS = 4_000;
// Sitniks blocks the key for a minute after HTTP 429; add a margin
const RATE_LIMIT_PAUSE_MS = 70_000;
const BACKGROUND_YIELD_MS = 180_000;
const SITNIKS_BASE_URL = 'https://crm.sitniks.com/open-api';

function readRequired(name: string): string {
  const value = process.env[name]?.trim();
  if (!value) throw new Error(`Missing env variable: ${name}`);
  return value;
}

/** A key pasted into .env may carry an invisible line break at its end: it would make every request fail. */
function readOptionalKey(name: string): string | undefined {
  return process.env[name]?.trim() || undefined;
}

export const appConfig: AppConfig = {
  port: Number(process.env.PORT ?? DEFAULT_PORT),
  sitniksApiKey: readRequired('SITNIKS_API_KEY'),
  sitniksStatsApiKey: readOptionalKey('SITNIKS_STATS_API_KEY'),
  sitniksProxyUrl: readOptionalKey('SITNIKS_PROXY_URL'),
  sitniksStatsProxyUrl: readOptionalKey('SITNIKS_STATS_PROXY_URL'),
  webhookToken: readRequired('WEBHOOK_TOKEN'),
  sitniksBaseUrl: SITNIKS_BASE_URL,
  // Safe by default: chats are changed only when DRY_RUN=false
  dryRun: process.env.DRY_RUN !== 'false',
  instagramDryRun: process.env.INSTAGRAM_DRY_RUN !== 'false',
  pollIntervalMs: POLL_INTERVAL_MS,
  requestTimeoutMs: REQUEST_TIMEOUT_MS,
  rateLimitPauseMs: RATE_LIMIT_PAUSE_MS,
  requestGapMs: REQUEST_GAP_MS,
  backgroundYieldMs: BACKGROUND_YIELD_MS,
  statsRequestGapMs: Number(process.env.STATS_REQUEST_GAP_MS ?? STATS_REQUEST_GAP_MS),
  // Notifications are optional: without both values nothing is sent
  telegramBotToken: process.env.TELEGRAM_BOT_TOKEN || undefined,
  telegramChatId: process.env.TELEGRAM_CHAT_ID || undefined,
  telegramAlertChatId: process.env.TELEGRAM_ALERT_CHAT_ID || undefined,
  // Measurements of the chat counts; the folder is a docker volume, so a restart keeps them
  statsFile: process.env.STATS_FILE ?? 'data/stats.jsonl',
  // Changes of the responsible manager in "Вибір товару"; the file with the last known managers lies next to it
  assignmentsFile: process.env.ASSIGNMENTS_FILE ?? 'data/assignments.jsonl',
  statsCacheFile: process.env.STATS_CACHE_FILE ?? 'data/stats-cache.json',
  backgroundChecksEnabled: process.env.BACKGROUND_CHECKS !== 'false',
};
