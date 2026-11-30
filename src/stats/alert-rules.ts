export type AlertStatus = 'newChats' | 'productChoice';
export type AlertLevel = 'ok' | 'attention' | 'critical';
export type AlertKind = 'attention' | 'critical' | 'recovered';

export type AlertState = {
  level: AlertLevel;
  sentAt: number;
};

type Limits = {
  attention: number;
  critical: number;
  // The number of unanswered chats that is critical when it stays for a whole hour
  hourly: number;
};

export const ALERT_STATUSES: AlertStatus[] = ['newChats', 'productChoice'];
export const STATUS_NAMES = { newChats: 'Новий', productChoice: 'Вибір товару' };

// Based on the measurements of 24-30 November: "Новий" is normally 0-1, "Вибір товару" 2-4 unanswered chats
const LIMITS = {
  newChats: { attention: 3, critical: 5, hourly: 5 },
  productChoice: { attention: 6, critical: 8, hourly: 5 },
};
const MEASUREMENT_MINUTES = 10;
const SUSTAINED_POINTS = 3;
const HOUR_POINTS = 6;
const REMINDER_MS = 60 * 60_000;
// The night backlog is normal: managers do not answer until the morning, so alerts start at 10:00 Kyiv time
const ALERTS_FROM_HOUR = 10;

export function isAlertHour(kyivHour: number): boolean {
  return kyivHour >= ALERTS_FROM_HOUR;
}

function stayedAtLeast(counts: number[], points: number, limit: number): boolean {
  return counts.length >= points && counts.slice(-points).every((value) => value >= limit);
}

/** The level for one status; counts are the unanswered chats of the latest measurements, oldest first. */
export function alertLevel(options: { status: AlertStatus; counts: number[] }): AlertLevel {
  const limits: Limits = LIMITS[options.status];
  const { counts } = options;
  const latest = counts[counts.length - 1] ?? 0;
  if (latest >= limits.critical || stayedAtLeast(counts, HOUR_POINTS, limits.hourly)) return 'critical';
  if (stayedAtLeast(counts, SUSTAINED_POINTS, limits.attention)) return 'attention';
  return 'ok';
}

type DecisionOptions = {
  previous: AlertState | undefined;
  level: AlertLevel;
  nowMs: number;
};

function afterCritical(options: DecisionOptions): AlertKind | undefined {
  const { previous, nowMs } = options;
  const isReminderDue = previous !== undefined && nowMs - previous.sentAt >= REMINDER_MS;
  return isReminderDue ? 'critical' : undefined;
}

function levelBefore(previous: AlertState | undefined): AlertLevel {
  return previous ? previous.level : 'ok';
}

function messageForCritical(options: DecisionOptions): AlertKind | undefined {
  return levelBefore(options.previous) === 'critical' ? afterCritical(options) : 'critical';
}

/** What to send now: a message only when the level gets worse, a critical level is repeated hourly, and a recovery is told once. */
export function alertToSend(options: DecisionOptions): AlertKind | undefined {
  const before = levelBefore(options.previous);
  if (options.level === 'ok') return before === 'critical' ? 'recovered' : undefined;
  if (options.level === 'attention') return before === 'ok' ? 'attention' : undefined;
  return messageForCritical(options);
}

type TextOptions = {
  kind: AlertKind;
  status: AlertStatus;
  unanswered: number;
  total: number;
};

export function alertText(options: TextOptions): string {
  const name = `«${STATUS_NAMES[options.status]}»`;
  const numbers = `${options.unanswered} без відповіді, усього ${options.total}`;
  if (options.kind === 'recovered') return `✅ ${name}: вже не критично — ${numbers}.`;
  if (options.kind === 'attention') {
    return `⚠️ Увага: ${name} — ${numbers}. Тримається вже ${SUSTAINED_POINTS * MEASUREMENT_MINUTES} хв.`;
  }
  return `🚨 Критично: ${name} — ${numbers}. Потрібно відповісти клієнтам.`;
}
