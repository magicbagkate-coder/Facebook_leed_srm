import type { SitniksChat } from '#app/sitniks/sitniks.types.js';

export const NO_MANAGER = 'без ответственного';

export type Holder = {
  id: string;
  name: string;
};

export type HoldersByChat = { [chatId: string]: Holder };

/** One change of the responsible manager of a chat. */
export type AssignmentChange = {
  at: string;
  chatId: string;
  client: string;
  from: string;
  to: string;
};

type FindChangesOptions = {
  previous: HoldersByChat;
  chats: SitniksChat[];
  at: string;
};

type ChangeOptions = {
  before: Holder;
  chat: SitniksChat;
  at: string;
};

export type FoundChanges = {
  changes: AssignmentChange[];
  holders: HoldersByChat;
};

export function holderOf(chat: SitniksChat): Holder {
  const id = chat.assignedManagerId === undefined || chat.assignedManagerId === null ? '' : String(chat.assignedManagerId);
  return { id, name: chat.assignedManagerName || NO_MANAGER };
}

function changeOf(options: ChangeOptions): AssignmentChange {
  const { before, chat, at } = options;
  return { at, chatId: chat.id, client: chat.userName, from: before.name, to: holderOf(chat).name };
}

/**
 * Compares the managers of the chats with the last known ones. A chat seen for the first time is only remembered,
 * a change is reported when the manager is different from the remembered one. Chats that are gone are forgotten.
 */
export function findChanges(options: FindChangesOptions): FoundChanges {
  const changes: AssignmentChange[] = [];
  const holders: HoldersByChat = {};
  for (const chat of options.chats) {
    const before = options.previous[chat.id];
    holders[chat.id] = holderOf(chat);
    if (before !== undefined && before.id !== holders[chat.id].id) {
      changes.push(changeOf({ before, chat, at: options.at }));
    }
  }
  return { changes, holders };
}
