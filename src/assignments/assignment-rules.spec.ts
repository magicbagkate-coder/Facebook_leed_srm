import { findChanges, NO_MANAGER } from '#app/assignments/assignment-rules.js';
import type { SitniksChat } from '#app/sitniks/sitniks.types.js';

function buildChat(options: { id: string; managerId?: number | null; managerName?: string | null }): SitniksChat {
  return {
    id: options.id,
    initialSource: 'instagram',
    ownerName: 'Page',
    userId: `client-${options.id}`,
    userName: `User ${options.id}`,
    status: 'Вибір товару',
    tags: [],
    assignedManagerId: options.managerId,
    assignedManagerName: options.managerName,
  };
}

describe('findChanges', () => {
  const at = '2026-12-14T10:00:00Z';

  it('only remembers a chat seen for the first time', () => {
    const result = findChanges({ previous: {}, chats: [buildChat({ id: 'a', managerId: 1, managerName: 'Віолетта' })], at });
    expect(result.changes).toEqual([]);
    expect(result.holders['a']).toEqual({ id: '1', name: 'Віолетта' });
  });

  it('reports who passed the chat to whom', () => {
    const previous = { a: { id: '1', name: 'Віолетта' } };
    const result = findChanges({ previous, chats: [buildChat({ id: 'a', managerId: 2, managerName: 'Аліна' })], at });
    expect(result.changes).toEqual([{ at, chatId: 'a', client: 'User a', from: 'Віолетта', to: 'Аліна' }]);
  });

  it('reports a chat that lost its manager, and stays silent when nothing changed', () => {
    const previous = { a: { id: '1', name: 'Віолетта' }, b: { id: '2', name: 'Аліна' } };
    const chats = [buildChat({ id: 'a', managerId: null, managerName: null }), buildChat({ id: 'b', managerId: 2, managerName: 'Аліна' })];
    const result = findChanges({ previous, chats, at });
    expect(result.changes).toHaveLength(1);
    expect(result.changes[0].to).toBe(NO_MANAGER);
  });

  it('forgets chats that are gone', () => {
    const result = findChanges({ previous: { gone: { id: '3', name: 'Х' } }, chats: [], at });
    expect(result.holders).toEqual({});
  });
});
