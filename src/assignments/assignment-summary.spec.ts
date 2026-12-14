import type { AssignmentChange } from '#app/assignments/assignment-rules.js';
import { dueSummaryTime, summaryDay, summaryText } from '#app/assignments/assignment-summary.js';

function buildChange(options: { chatId: string; from: string; to: string }): AssignmentChange {
  return { at: '2026-12-14T10:00:00Z', client: 'client', ...options };
}

describe('assignment summary', () => {
  it('goes out at 00:30 for the ended day and at 16:00 for today', () => {
    // 2026-12-15 00:32 in Kyiv (UTC+2)
    const night = new Date('2026-12-14T22:32:00Z');
    expect(dueSummaryTime(night)).toBe('00:30');
    expect(summaryDay(night)).toBe('2026-12-14');
    const afternoon = new Date('2026-12-14T14:05:00Z');
    expect(dueSummaryTime(afternoon)).toBe('16:00');
    expect(summaryDay(afternoon)).toBe('2026-12-14');
    expect(dueSummaryTime(new Date('2026-12-14T22:10:00Z'))).toBeUndefined();
    expect(dueSummaryTime(new Date('2026-12-14T22:45:00Z'))).toBeUndefined();
    expect(dueSummaryTime(new Date('2026-12-14T10:30:00Z'))).toBeUndefined();
  });

  it('counts changes, chats and pairs', () => {
    const text = summaryText({
      day: '2026-12-14',
      until: '16:00',
      changes: [
        buildChange({ chatId: 'a', from: 'Ольга', to: 'Аліна' }),
        buildChange({ chatId: 'b', from: 'Ольга', to: 'Аліна' }),
        buildChange({ chatId: 'a', from: 'Аліна', to: 'Інесса' }),
        buildChange({ chatId: 'c', from: 'без ответственного', to: 'Ольга' }),
      ],
    });
    expect(text).toContain('Всего смен: 4, чатов: 3');
    expect(text).toContain('Передали от одного менеджера другому: 3');
    expect(text).toContain('2 — Ольга → Аліна');
    expect(text).toContain('1 — Ольга');
  });

  it('says so when the day had no changes', () => {
    expect(summaryText({ day: '2026-12-14',
      until: '16:00', changes: [] })).toContain('Всего смен: 0, чатов: 0');
  });
});
