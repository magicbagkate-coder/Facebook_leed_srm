import { type AssignmentChange, NO_MANAGER } from '#app/assignments/assignment-rules.js';
import { kyivDay, kyivHour } from '#app/stats/stats-store.js';

// Times of the day (Kyiv) when the summary goes out; it is sent in the first 10 minutes after the time
const SUMMARY_TIMES = ['00:30', '16:00'];
const SEND_WINDOW_MINUTES = 10;
const MINUTES_IN_HOUR = 60;
const MS_IN_HOUR = 3_600_000;
const KYIV_TIME_ZONE = 'Europe/Kyiv';

type SummaryOptions = {
  day: string;
  until: string;
  changes: AssignmentChange[];
};

function kyivMinuteOfDay(moment: Date): number {
  return kyivHour(moment) * MINUTES_IN_HOUR + Number(new Intl.DateTimeFormat('en-GB', { timeZone: KYIV_TIME_ZONE, minute: '2-digit' }).format(moment));
}

function minutesOf(time: string): number {
  const [hour, minute] = time.split(':').map(Number);
  return hour * MINUTES_IN_HOUR + minute;
}

/** The summary time (like "16:00") that is due now, or undefined. */
export function dueSummaryTime(moment: Date): string | undefined {
  const now = kyivMinuteOfDay(moment);
  return SUMMARY_TIMES.find((time) => now >= minutesOf(time) && now < minutesOf(time) + SEND_WINDOW_MINUTES);
}

/** The Kyiv day the summary is about: the night summary (after midnight) covers the day that has just ended. */
export function summaryDay(moment: Date): string {
  return kyivDay(kyivHour(moment) === 0 ? new Date(moment.getTime() - MS_IN_HOUR) : moment);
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
  const { day, until, changes } = options;
  const given = changes.filter((change) => change.from === NO_MANAGER);
  const passed = changes.filter((change) => change.from !== NO_MANAGER);
  const chats = new Set(changes.map((change) => change.chatId)).size;
  return [
    `Смена ответственных в «Вибір товару» за ${day} до ${until}`,
    `Всего смен: ${changes.length}, чатов: ${chats}`,
    `Чат получил ответственного, когда его не было: ${given.length}`,
    `Передали от одного менеджера другому: ${passed.length}`,
    ...section('С кого на кого:', countLines(passed.map((change) => `${change.from} → ${change.to}`))),
    ...section('Кто передавал:', countLines(passed.map((change) => change.from))),
    ...section('Кто получал:', countLines(passed.map((change) => change.to))),
    ...section('Получили чат без ответственного:', countLines(given.map((change) => change.to))),
  ].join('\n');
}
