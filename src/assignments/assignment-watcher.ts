import { Inject, Injectable, Logger, OnModuleDestroy, OnModuleInit } from '@nestjs/common';

import { type AssignmentChange, findChanges } from '#app/assignments/assignment-rules.js';
import { AssignmentStore } from '#app/assignments/assignment-store.js';
import { appConfig } from '#app/config/app-config.js';
import { JobRunner } from '#app/monitor/job-runner.js';
import { PRODUCT_STATUS } from '#app/monitor/monitor.constants.js';
import type { SitniksClient } from '#app/sitniks/sitniks-client.js';
import { SitniksStatsClient } from '#app/sitniks/sitniks-stats-client.js';

const WATCH_INTERVAL_MS = 300_000;
// Starts after the urgent checks and the statistics have settled
const WATCH_FIRST_RUN_DELAY_MS = 240_000;

/**
 * Every 5 minutes looks at the chats of "Вибір товару" and writes down when the responsible manager of a chat changed.
 * Sitniks keeps no such history, so it can be collected only from the moment this watcher runs.
 */
@Injectable()
export class AssignmentWatcher implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(AssignmentWatcher.name);
  private readonly runner = new JobRunner({
    name: 'AssignmentWatch',
    intervalMs: WATCH_INTERVAL_MS,
    firstRunDelayMs: WATCH_FIRST_RUN_DELAY_MS,
    lane: 'low',
    run: (): Promise<unknown> => this.watch(),
  });

  constructor(
    @Inject(SitniksStatsClient) private readonly sitniks: SitniksClient,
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
    const chats = await this.sitniks.listChats({ status: PRODUCT_STATUS });
    const { changes, holders } = findChanges({
      previous: await this.store.readHolders(),
      chats,
      at: new Date().toISOString(),
    });
    await this.store.appendChanges(changes);
    await this.store.saveHolders(holders);
    if (changes.length > 0) this.logger.log(`Responsible manager changed in ${changes.length} chat(s)`);
    return changes;
  }
}
