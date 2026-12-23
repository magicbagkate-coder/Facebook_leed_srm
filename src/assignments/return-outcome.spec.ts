import type { ChatReturn } from '#app/assignments/return-finder.js';
import { markRestored } from '#app/assignments/return-outcome.js';
import { noteOwnMove } from '#app/monitor/own-moves.js';

const HOLDER = { id: '1', name: 'Марія' };

function returned(chatId: string, agoMs: number): ChatReturn {
  const at = new Date(Date.now() - agoMs).toISOString();
  return { at, chatId, client: 'client', status: 'Новий БОТ', manager: 'Марія', managerAfter: 'Марія' };
}

describe('markRestored', () => {
  it('leaves a chat that is still not in the choice status', () => {
    const item = returned('away', 60_000);
    expect(markRestored([item], {})).toEqual([item]);
  });

  it('marks a chat put back by a manager', () => {
    const [item] = markRestored([returned('by-manager', 60_000)], { 'by-manager': HOLDER });
    expect(item.restoredBy).toBe('manager');
  });

  it('marks a chat put back by this service', () => {
    noteOwnMove('by-bot', 'Вибір товару');
    const [item] = markRestored([returned('by-bot', 60_000)], { 'by-bot': HOLDER });
    expect(item.restoredBy).toBe('bot');
  });

  it('does not count a move of this service made before the return', () => {
    noteOwnMove('earlier', 'Вибір товару');
    const [item] = markRestored([returned('earlier', -60_000)], { earlier: HOLDER });
    expect(item.restoredBy).toBe('manager');
  });

  it('keeps the first outcome', () => {
    const item: ChatReturn = { ...returned('done', 60_000), restoredBy: 'bot' };
    expect(markRestored([item], { done: HOLDER })).toEqual([item]);
  });
});
