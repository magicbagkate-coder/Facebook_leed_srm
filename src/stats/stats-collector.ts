import { Inject, Injectable, Logger, OnModuleDestroy, OnModuleInit } from '@nestjs/common';

import { appConfig } from '#app/config/app-config.js';
import { JobRunner } from '#app/monitor/job-runner.js';
import { PRODUCT_STATUS, WATCHED_STATUS } from '#app/monitor/monitor.constants.js';
import type { SitniksChat } from '#app/sitniks/sitniks.types.js';
import type { SitniksClient } from '#app/sitniks/sitniks-client.js';
import { SitniksStatsClient } from '#app/sitniks/sitniks-stats-client.js';
import type { CachedChat, StatsPoint, StatusCounts } from '#app/stats/stats.types.js';
import { StatsAlerts } from '#app/stats/stats-alerts.js';
import { kyivDay, StatsStore } from '#app/stats/stats-store.js';

const STATS_INTERVAL_MS = 600_000;
// The first pass reads the last message of every chat, so it waits until the urgent checks have settled
const STATS_FIRST_RUN_DELAY_MS = 180_000;

// A measurement is saved when at most 10% of the chats (but not fewer than 3) could not be read
const ALLOWED_FAILED_SHARE = 0.1;
const MIN_ALLOWED_FAILED_READS = 3;

// The cache is written to disk after every 20 newly read chats, so a restart in the middle of a long pass loses little
const SAVE_EVERY_READS = 20;

/**
 * Every 10 minutes counts the chats of "Новий" and "Вибір товару": all of them and those without an answer
 * (the newest direct message is the client's; public comments are not counted). The last message of a chat is read again only when the chat changed.
 */
@Injectable()
export class StatsCollector implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(StatsCollector.name);
  private readonly cache = new Map<string, CachedChat>();
  private readonly seenIds = new Set<string>();
  private failedReads = 0;
  private unsavedReads = 0;
  private readonly runner = new JobRunner({
    name: 'StatsCollect',
    intervalMs: STATS_INTERVAL_MS,
    firstRunDelayMs: STATS_FIRST_RUN_DELAY_MS,
    lane: 'low',
    run: (): Promise<unknown> => this.collect(),
  });

  constructor(
    @Inject(SitniksStatsClient) private readonly sitniks: SitniksClient,
    private readonly store: StatsStore,
    private readonly alerts: StatsAlerts,
  ) {}

  async onModuleInit(): Promise<void> {
    if (!appConfig.backgroundChecksEnabled) {
      this.logger.warn('Stats collector is switched off (BACKGROUND_CHECKS=false)');
      return;
    }
    await this.loadCache();
    this.logger.log(`Stats collector started, ${this.cache.size} chats remembered`);
    this.runner.start();
  }

  onModuleDestroy(): void {
    this.runner.stop();
  }

  /** Takes back what was remembered before the last stop of the service. */
  async loadCache(): Promise<void> {
    for (const [chatId, cached] of Object.entries(await this.store.readCache())) this.cache.set(chatId, cached);
  }

  async collect(): Promise<StatsPoint> {
    try {
      return await this.measure();
    } finally {
      await this.saveCache();
    }
  }

  private async saveCache(): Promise<void> {
    this.unsavedReads = 0;
    try {
      await this.store.saveCache(Object.fromEntries(this.cache));
    } catch (error) {
      this.logger.warn(`The cache of chats was not saved: ${error instanceof Error ? error.message : String(error)}`);
    }
  }

  private async measure(): Promise<StatsPoint> {
    this.seenIds.clear();
    this.failedReads = 0;
    const newChats = await this.countStatus(WATCHED_STATUS);
    const productChoice = await this.countStatus(PRODUCT_STATUS);
    this.forgetMovedChats();
    this.assertEnoughRead(newChats.total + productChoice.total);
    const point = { at: new Date().toISOString(), newChats, productChoice };
    await this.store.append(point);
    await this.alerts.check({ points: await this.store.readDay(kyivDay(new Date(point.at))), nowMs: Date.parse(point.at) });
    return point;
  }

  private async countStatus(status: string): Promise<StatusCounts> {
    const chats = await this.sitniks.listChats({ status });
    let unanswered = 0;
    for (const chat of chats) {
      this.seenIds.add(chat.id);
      if (await this.isUnanswered(chat)) unanswered += 1;
    }
    return { total: chats.length, unanswered };
  }

  /**
   * A chat that could not be read now (for example, Sitniks said "too many requests") keeps its previous answer
   * and is read again at the next pass, so one failure does not lose the whole measurement.
   */
  private async isUnanswered(chat: SitniksChat): Promise<boolean> {
    const lastMessageAt = chat.lastMessageCreatedAt ?? '';
    const cached = this.cache.get(chat.id);
    if (cached?.lastMessageAt === lastMessageAt) return cached.isUnanswered;
    return this.readOrKeep({ chat, lastMessageAt, cached });
  }

  private async readOrKeep(options: { chat: SitniksChat; lastMessageAt: string; cached?: CachedChat }): Promise<boolean> {
    try {
      return await this.readUnanswered(options);
    } catch (error) {
      this.noteFailedRead(options.chat.id, error);
      return options.cached?.isUnanswered ?? false;
    }
  }

  private noteFailedRead(chatId: string, error: unknown): void {
    this.failedReads += 1;
    this.logger.warn(`Chat ${chatId} could not be read: ${error instanceof Error ? error.message : String(error)}`);
  }

  private async readUnanswered(options: { chat: SitniksChat; lastMessageAt: string }): Promise<boolean> {
    const { chat, lastMessageAt } = options;
    const latest = await this.sitniks.newestDirectMessage(chat.id);
    const isUnanswered = latest !== undefined && latest.sentBy === chat.userId;
    this.cache.set(chat.id, { lastMessageAt, isUnanswered });
    this.unsavedReads += 1;
    if (this.unsavedReads >= SAVE_EVERY_READS) await this.saveCache();
    return isUnanswered;
  }

  /** Too many unread chats would make the numbers misleading: then the measurement is skipped and the next pass goes on. */
  private assertEnoughRead(total: number): void {
    const allowed = Math.max(MIN_ALLOWED_FAILED_READS, Math.floor(total * ALLOWED_FAILED_SHARE));
    if (this.failedReads <= allowed) return;
    throw new Error(`${this.failedReads} of ${total} chats could not be read, the measurement is not saved`);
  }

  /** Chats that left the two statuses are dropped, so the cache does not grow forever. */
  private forgetMovedChats(): void {
    for (const chatId of this.cache.keys()) {
      if (!this.seenIds.has(chatId)) this.cache.delete(chatId);
    }
  }
}
