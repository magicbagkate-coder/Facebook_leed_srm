import { holderOf,type HoldersByChat } from '#app/assignments/assignment-rules.js';
import { NEW_BOT_STATUS, TARGET_STATUS } from '#app/monitor/monitor.constants.js';
import { isOwnMove } from '#app/monitor/own-moves.js';
import type { SitniksChat } from '#app/sitniks/sitniks.types.js';

// Every missing chat costs one request; the rest waits for the next pass, so the statistics are not held up
export const MAX_LOOKUPS = 20;
const BOT_STATUSES = [NEW_BOT_STATUS, TARGET_STATUS];

/** A chat that somebody moved by hand from "Вибір товару" back to a bot status. */
export type ChatReturn = {
  // When we noticed it: up to one watch interval later than the move itself
  at: string;
  // The last change of the chat card in Sitniks, usually the move itself
  cardChangedAt?: string;
  chatId: string;
  client: string;
  status: string;
  // The responsible manager before the move and after it
  manager: string;
  managerAfter: string;
  // Filled in when the chat is seen in "Вибір товару" again
  restoredAt?: string;
  restoredBy?: 'bot' | 'manager';
};

type FindReturnsOptions = {
  previous: HoldersByChat;
  current: HoldersByChat;
  // When the previous list was read: later moves of this service are not manual
  sinceMs: number;
  getChat: (chatId: string) => Promise<SitniksChat>;
};

export type FoundReturns = {
  returns: ChatReturn[];
  // Chats that could not be checked now; they are checked again in the next pass
  unchecked: HoldersByChat;
};

function isManualReturn(chat: SitniksChat, sinceMs: number): boolean {
  if (!BOT_STATUSES.includes(chat.status)) return false;
  return !isOwnMove({ chatId: chat.id, status: chat.status, sinceMs });
}

function returnOf(chat: SitniksChat, manager: string): ChatReturn {
  return {
    at: new Date().toISOString(),
    cardChangedAt: chat.updatedAt,
    chatId: chat.id,
    client: chat.userName,
    status: chat.status,
    manager,
    managerAfter: holderOf(chat).name,
  };
}

/** Looks up the chats that left "Вибір товару" since the previous pass and picks those returned to a bot status by hand. */
export async function findReturns(options: FindReturnsOptions): Promise<FoundReturns> {
  const { previous, current, sinceMs, getChat } = options;
  const goneIds = Object.keys(previous).filter((chatId) => current[chatId] === undefined);
  const returns: ChatReturn[] = [];
  const unchecked: HoldersByChat = {};
  for (const chatId of goneIds.slice(MAX_LOOKUPS)) unchecked[chatId] = previous[chatId];
  for (const chatId of goneIds.slice(0, MAX_LOOKUPS)) {
    try {
      const chat = await getChat(chatId);
      if (isManualReturn(chat, sinceMs)) returns.push(returnOf(chat, previous[chatId].name));
    } catch {
      unchecked[chatId] = previous[chatId];
    }
  }
  return { returns, unchecked };
}
