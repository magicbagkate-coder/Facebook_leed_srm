import type { Logger } from '@nestjs/common';

import {
  BOT_FIRST_LOOKBACK_MS,
  BOT_OVERLAP_MS,
  DIALOG_WINDOW_MS,
  SETTLE_AFTER_MS,
  WIDE_SCAN_BATCH,
  WIDE_SCAN_INTERVAL_MS,
} from '#app/monitor/monitor.constants.js';
import { reviewEach } from '#app/monitor/pass.js';
import type { SitniksChat } from '#app/sitniks/sitniks.types.js';
import type { SitniksClient } from '#app/sitniks/sitniks-client.js';

type ReplyScanOptions = {
  sitniks: SitniksClient;
  logger: Logger;
  status: string;
  source: string;
  // Returns true when the chat was (or would be) moved
  review: (chat: SitniksChat) => Promise<boolean>;
};

type Selection = {
  chats: SitniksChat[];
  hasLeftover: boolean;
};

function lastMessageMs(chat: SitniksChat): number {
  return chat.lastMessageCreatedAt ? Date.parse(chat.lastMessageCreatedAt) : Date.now();
}

/**
 * Looks for client replies in one bot status. Most passes read only the chats with fresh messages.
 * Once an hour a wide pass covers the last 6 hours and finds chats that somebody put into the status by hand
 * after the client had written. Chats already judged are not read again until a new message arrives, and
 * a wide pass reads only a small batch of older chats, so fresh replies never wait long.
 */
export class ReplyScan {
  private lastScanAt = 0;
  private lastWideAt = 0;
  // chat id -> time of its last message when the chat was judged and left in place
  private readonly settled = new Map<string, number>();

  constructor(private readonly options: ReplyScanOptions) {}

  async run(): Promise<string[]> {
    const { sitniks, logger, status, source } = this.options;
    const startedAt = Date.now();
    const isWide = startedAt - this.lastWideAt >= WIDE_SCAN_INTERVAL_MS;
    const freshFrom = this.freshFrom(startedAt);
    const startMs = isWide ? startedAt - BOT_FIRST_LOOKBACK_MS : freshFrom;
    const listed = await sitniks.listChats({ status, initialSource: source, startDate: new Date(startMs).toISOString() });
    const { chats, hasLeftover } = this.select(listed, freshFrom);
    const result = await reviewEach({ chats, logger, review: (chat) => this.judge(chat) });
    if (result.failedCount === 0) this.lastScanAt = startedAt;
    // With a leftover the next pass is wide again and takes the next batch
    if (isWide && !hasLeftover) this.lastWideAt = startedAt;
    this.forgetOld(startedAt);
    return result.movedIds;
  }

  /** The last successful scan minus an overlap; after a restart only the overlap, the wide pass covers the rest. */
  private freshFrom(nowMs: number): number {
    const lastScanAt = this.lastScanAt === 0 ? nowMs : this.lastScanAt;
    return Math.max(lastScanAt - BOT_OVERLAP_MS, nowMs - BOT_FIRST_LOOKBACK_MS);
  }

  /** All fresh chats and a batch of older ones, the newest first. */
  private select(listed: SitniksChat[], freshFrom: number): Selection {
    const pending = listed
      .filter((chat) => this.settled.get(chat.id) !== lastMessageMs(chat))
      .sort((left, right) => lastMessageMs(right) - lastMessageMs(left));
    const fresh = pending.filter((chat) => lastMessageMs(chat) >= freshFrom);
    const older = pending.filter((chat) => lastMessageMs(chat) < freshFrom);
    return { chats: [...fresh, ...older.slice(0, WIDE_SCAN_BATCH)], hasLeftover: older.length > WIDE_SCAN_BATCH };
  }

  private async judge(chat: SitniksChat): Promise<boolean> {
    const isMoved = await this.options.review(chat);
    // A message of the last minute may be missing from the messages we have just read, so look once more
    const isOldEnough = Date.now() - lastMessageMs(chat) >= SETTLE_AFTER_MS;
    if (!isMoved && isOldEnough) this.settled.set(chat.id, lastMessageMs(chat));
    return isMoved;
  }

  private forgetOld(nowMs: number): void {
    for (const [chatId, messageMs] of this.settled) {
      if (nowMs - messageMs > DIALOG_WINDOW_MS) this.settled.delete(chatId);
    }
  }
}
