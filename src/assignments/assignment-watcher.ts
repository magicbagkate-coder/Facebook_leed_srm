import { Inject, Injectable, Logger, OnModuleDestroy, OnModuleInit } from '@nestjs/common';

import { type AssignmentChange, findChanges, type HoldersByChat } from '#app/assignments/assignment-rules.js';
import { AssignmentStore } from '#app/assignments/assignment-store.js';
import { findReturns } from '#app/assignments/return-finder.js';
import { markRestored } from '#app/assignments/return-outcome.js';
import { appConfig } from '#app/config/app-config.js';
import { JobRunner } from '#app/monitor/job-runner.js';
import { PRODUCT_STATUS } from '#app/monitor/monitor.constants.js';
import { SitniksStatsClient } from '#app/sitniks/sitniks-stats-client.js';

const WATCH_INTERVAL_MS = 300_000;
// Starts after the urgent checks and the statistics have settled
const WATCH_FIRST_RUN_DELAY_MS = 240_000;

/**
 * Every 5 minutes looks at the chats of "Вибір товару" and writes down when the responsible manager of a chat changed.
 * Also writes down the chats that somebody returned by hand to "Новий БОТ" or "Фейсбук".
 * Sitniks keeps no such history, so it can be collected only from the moment this watcher runs.
 */
@Injectable()
export class AssignmentWatcher implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(AssignmentWatcher.name);
  private lastListAt = 0;
  private readonly runner = new JobRunner({
    name: 'AssignmentWatch',
    intervalMs: WATCH_INTERVAL_MS,
    firstRunDelayMs: WATCH_FIRST_RUN_DELAY_MS,
    lane: 'low',
    run: (): Promise<unknown> => this.watch(),
  });

  constructor(
    @Inject(SitniksStatsClient) private readonly sitniks: SitniksStatsClient,
    private readonly store: AssignmentStore,
  ) {}

  onModuleInit(): void {
    if (!appConfig.backgroundChecksEnabled) {
      this.logger.warn('Assignment watcher is switched off (BACKGROUND_CHECKS=false)');
      return;
    }
    this.logger.log('Assignment watcher started');
    this.runner.start();
  }

  onModuleDestroy(): void {
    this.runner.stop();
  }

  async watch(): Promise<AssignmentChange[]> {
    const listStartedAt = Date.now();
    const chats = await this.sitniks.listChats({ status: PRODUCT_STATUS });
    const previous = await this.store.readHolders();
    const { changes, holders } = findChanges({
      previous,
      chats,
      at: new Date().toISOString(),
    });
    await this.store.appendChanges(changes);
    const unchecked = await this.recordReturns(previous, holders);
    await this.recordRestored(holders);
    await this.store.saveHolders({ ...holders, ...unchecked });
    this.lastListAt = listStartedAt;
    if (changes.length > 0) this.logger.log(`Responsible manager changed in ${changes.length} chat(s)`);
    return changes;
  }

  private async recordRestored(current: HoldersByChat): Promise<void> {
    const known = await this.store.readReturns();
    const marked = markRestored(known, current);
    if (marked.every((item, index) => item === known[index])) return;
    await this.store.saveReturns(marked);
  }

  /** Returns the chats that could not be checked, so the next pass checks them. */
  private async recordReturns(previous: HoldersByChat, current: HoldersByChat): Promise<HoldersByChat> {
    const { returns, unchecked } = await findReturns({
      previous,
      current,
      sinceMs: this.lastListAt,
      getChat: (chatId) => this.sitniks.getChat(chatId),
    });
    await this.store.appendReturns(returns);
    if (returns.length > 0) this.logger.log(`Returned by hand from "${PRODUCT_STATUS}": ${returns.length} chat(s)`);
    return unchecked;
  }
}
