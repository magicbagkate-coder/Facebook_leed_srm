import type { TelegramNotifier } from '#app/notify/telegram-notifier.js';
import type { StatsPoint } from '#app/stats/stats.types.js';
import { StatsAlerts } from '#app/stats/stats-alerts.js';

const MINUTE_MS = 60_000;
// 2026-11-26 10:00 in Kyiv (UTC+2)
const TEN_KYIV_MS = Date.parse('2026-11-26T08:00:00Z');

function buildPoint(options: { minute: number; newUnanswered: number; productUnanswered: number }): StatsPoint {
  return {
    at: new Date(TEN_KYIV_MS + options.minute * MINUTE_MS).toISOString(),
    newChats: { total: 10, unanswered: options.newUnanswered },
    productChoice: { total: 150, unanswered: options.productUnanswered },
  };
}

describe('StatsAlerts', () => {
  const sent: string[] = [];
  const notifier = {
    sendAlert: async (text: string): Promise<boolean> => {
      sent.push(text);
      return true;
    },
  } as unknown as TelegramNotifier;

  beforeEach(() => {
    sent.length = 0;
  });

  async function feed(alerts: StatsAlerts, counts: { newChats: number; productChoice: number }[], from = 0): Promise<void> {
    const points: StatsPoint[] = [];
    for (const [index, count] of counts.entries()) {
      const minute = from + index * 10;
      points.push(buildPoint({ minute, newUnanswered: count.newChats, productUnanswered: count.productChoice }));
      await alerts.check({ points, nowMs: TEN_KYIV_MS + minute * MINUTE_MS });
    }
  }

  it('sends one critical message and later one recovery message', async () => {
    const alerts = new StatsAlerts(notifier);
    await feed(alerts, [
      { newChats: 1, productChoice: 2 },
      { newChats: 6, productChoice: 2 },
      { newChats: 7, productChoice: 2 },
      { newChats: 1, productChoice: 2 },
    ]);
    expect(sent).toHaveLength(2);
    expect(sent[0]).toContain('Критично');
    expect(sent[0]).toContain('Новий');
    expect(sent[1]).toContain('вже не критично');
  });

  it('asks for attention only after three measurements in a row', async () => {
    const high = { newChats: 0, productChoice: 6 };
    await feed(new StatsAlerts(notifier), [high, high]);
    expect(sent).toEqual([]);
    await feed(new StatsAlerts(notifier), [high, high, high]);
    expect(sent).toHaveLength(1);
    expect(sent[0]).toContain('Увага');
    expect(sent[0]).toContain('Вибір товару');
  });

  it('stays silent at night, when the backlog grows', async () => {
    const alerts = new StatsAlerts(notifier);
    const nightMs = Date.parse('2026-11-26T03:00:00Z');
    const points = [{ ...buildPoint({ minute: 0, newUnanswered: 20, productUnanswered: 20 }), at: new Date(nightMs).toISOString() }];
    await alerts.check({ points, nowMs: nightMs });
    expect(sent).toEqual([]);
  });
});
