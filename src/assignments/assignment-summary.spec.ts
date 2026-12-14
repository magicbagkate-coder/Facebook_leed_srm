import type { AssignmentChange } from '#app/assignments/assignment-rules.js';
import { isSummaryTime, summaryDay, summaryText } from '#app/assignments/assignment-summary.js';

function buildChange(options: { chatId: string; from: string; to: string }): AssignmentChange {
  return { at: '2026-12-14T10:00:00Z', client: 'client', ...options };
}

describe('assignment summary', () => {
  it('goes out at 00:30 Kyiv time and is about the day that has ended', () => {
    // 2026-12-15 00:32 in Kyiv (UTC+2)
    const moment = new Date('2026-12-14T22:32:00Z');
    expect(isSummaryTime(moment)).toBe(true);
    expect(summaryDay(moment)).toBe('2026-12-14');
    expect(isSummaryTime(new Date('2026-12-14T22:10:00Z'))).toBe(false);
    expect(isSummaryTime(new Date('2026-12-14T22:45:00Z'))).toBe(false);
    expect(isSummaryTime(new Date('2026-12-14T12:32:00Z'))).toBe(false);
  });

  it('counts changes, chats and pairs', () => {
    const text = summaryText({
      day: '2026-12-14',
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
    expect(summaryText({ day: '2026-12-14', changes: [] })).toContain('Всего смен: 0, чатов: 0');
  });
});
