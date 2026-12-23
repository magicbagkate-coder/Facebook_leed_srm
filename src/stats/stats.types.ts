export type StatusCounts = {
  total: number;
  unanswered: number;
};

/** What we know about the newest message of a chat: when it was written and whether it is the client's. */
export type CachedChat = {
  lastMessageAt: string;
  isUnanswered: boolean;
};

export type ChatCache = { [chatId: string]: CachedChat };

/** One measurement: both watched statuses at one moment. */
/** A chat moved by hand from "Вибір товару" back to a bot status, as the page shows it. */
export type ReturnRow = {
  at: string;
  status: string;
  chatId: string;
};

export type StatsPoint = {
  at: string;
  newChats: StatusCounts;
  productChoice: StatusCounts;
};
