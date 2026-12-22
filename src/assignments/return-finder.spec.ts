import type { HoldersByChat } from '#app/assignments/assignment-rules.js';
import { findReturns, type FoundReturns, MAX_LOOKUPS } from '#app/assignments/return-finder.js';
import { noteOwnMove } from '#app/monitor/own-moves.js';
import type { SitniksChat } from '#app/sitniks/sitniks.types.js';

const HOLDER = { id: '1', name: 'Марія' };

function chatIn(id: string, status: string): SitniksChat {
  return { id, status, initialSource: 'instagram', ownerName: 'page', userId: 'u', userName: 'client', tags: [] };
}

function find(previous: HoldersByChat, getChat: (id: string) => Promise<SitniksChat>): Promise<FoundReturns> {
  return findReturns({ previous, current: { stays: HOLDER }, sinceMs: Date.now() - 300_000, getChat });
}

describe('findReturns', () => {
  it('reports a chat moved by hand to a bot status and does not look up chats that stay', async () => {
    const asked: string[] = [];
    const result = await find({ stays: HOLDER, back: HOLDER }, async (id) => {
      asked.push(id);
      return chatIn(id, 'Новий БОТ');
    });
    expect(asked).toEqual(['back']);
    expect(result.returns).toHaveLength(1);
    expect(result.returns[0]).toMatchObject({ chatId: 'back', manager: 'Марія', status: 'Новий БОТ' });
  });

  it('ignores a chat that went on to another status', async () => {
    const result = await find({ order: HOLDER }, async (id) => chatIn(id, 'Оформлення'));
    expect(result).toEqual({ returns: [], unchecked: {} });
  });

  it('ignores a move made by this service', async () => {
    noteOwnMove('own', 'Новий БОТ');
    const result = await find({ own: HOLDER }, async (id) => chatIn(id, 'Новий БОТ'));
    expect(result.returns).toEqual([]);
  });

  it('keeps a chat for the next pass when Sitniks did not answer', async () => {
    const result = await find({ failed: HOLDER }, () => Promise.reject(new Error('429')));
    expect(result).toEqual({ returns: [], unchecked: { failed: HOLDER } });
  });

  it('limits the number of lookups in one pass', async () => {
    const ids = [...Array(MAX_LOOKUPS + 3).keys()].map((index) => `chat${index}`);
    const previous = Object.fromEntries(ids.map((id) => [id, HOLDER]));
    const result = await find(previous, async (id) => chatIn(id, 'Фейсбук'));
    expect(result.returns).toHaveLength(MAX_LOOKUPS);
    expect(Object.keys(result.unchecked)).toHaveLength(3);
  });
});
