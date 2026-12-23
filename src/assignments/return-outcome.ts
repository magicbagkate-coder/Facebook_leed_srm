import type { HoldersByChat } from '#app/assignments/assignment-rules.js';
import type { ChatReturn } from '#app/assignments/return-finder.js';
import { PRODUCT_STATUS } from '#app/monitor/monitor.constants.js';
import { isOwnMove } from '#app/monitor/own-moves.js';

/** When the chat was returned to a bot status: the change of its card, or the moment we noticed it. */
export function returnedAt(item: ChatReturn): string {
  return item.cardChangedAt ?? item.at;
}

function outcomeOf(item: ChatReturn): ChatReturn {
  const sinceMs = Date.parse(returnedAt(item));
  const isOurs = isOwnMove({ chatId: item.chatId, status: PRODUCT_STATUS, sinceMs });
  return { ...item, restoredAt: new Date().toISOString(), restoredBy: isOurs ? 'bot' : 'manager' };
}

/** Marks the returned chats that are in "Вибір товару" again, with who put them back: this service or a manager. */
export function markRestored(returns: ChatReturn[], current: HoldersByChat): ChatReturn[] {
  return returns.map((item) => {
    const isBack = item.restoredBy === undefined && current[item.chatId] !== undefined;
    return isBack ? outcomeOf(item) : item;
  });
}
