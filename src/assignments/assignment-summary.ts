import { type AssignmentChange, NO_MANAGER } from '#app/assignments/assignment-rules.js';
import { kyivDay, kyivHour } from '#app/stats/stats-store.js';

const SUMMARY_HOUR = 0;
const SUMMARY_FROM_MINUTE = 30;
const SUMMARY_TO_MINUTE = 40;
const MS_IN_HOUR = 3_600_000;
const KYIV_TIME_ZONE = 'Europe/Kyiv';

type SummaryOptions = {
  day: string;
  changes: AssignmentChange[];
};

function kyivMinute(moment: Date): number {
  return Number(new Intl.DateTimeFormat('en-GB', { timeZone: KYIV_TIME_ZONE, minute: '2-digit' }).format(moment));
}

/** The summary goes out in the first minutes after 00:30 Kyiv time. */
export function isSummaryTime(moment: Date): boolean {
  const minute = kyivMinute(moment);
  return kyivHour(moment) === SUMMARY_HOUR && minute >= SUMMARY_FROM_MINUTE && minute < SUMMARY_TO_MINUTE;
}

/** The Kyiv day the summary is about: the one that has just ended. */
export function summaryDay(moment: Date): string {
  return kyivDay(new Date(moment.getTime() - MS_IN_HOUR));
}

function countLines(keys: string[]): string[] {
  const counts = new Map<string, number>();
  for (const key of keys) counts.set(key, (counts.get(key) ?? 0) + 1);
  return [...counts.entries()].sort((first, second) => second[1] - first[1]).map(([key, count]) => `${count} — ${key}`);
}

function section(title: string, lines: string[]): string[] {
  return lines.length === 0 ? [] : ['', title, ...lines];
}

/** Plain-text summary of one day: how many chats got another responsible manager, from whom to whom. */
export function summaryText(options: SummaryOptions): string {
  const { day, changes } = options;
  const given = changes.filter((change) => change.from === NO_MANAGER);
  const passed = changes.filter((change) => change.from !== NO_MANAGER);
  const chats = new Set(changes.map((change) => change.chatId)).size;
  return [
    `Смена ответственных в «Вибір товару» за ${day}`,
    `Всего смен: ${changes.length}, чатов: ${chats}`,
    `Чат получил ответственного, когда его не было: ${given.length}`,
    `Передали от одного менеджера другому: ${passed.length}`,
    ...section('С кого на кого:', countLines(passed.map((change) => `${change.from} → ${change.to}`))),
    ...section('Кто передавал:', countLines(passed.map((change) => change.from))),
    ...section('Кто получал:', countLines(passed.map((change) => change.to))),
    ...section('Получили чат без ответственного:', countLines(given.map((change) => change.to))),
  ].join('\n');
}
