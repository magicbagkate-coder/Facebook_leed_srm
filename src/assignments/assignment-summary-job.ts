import { Injectable, Logger, OnModuleDestroy, OnModuleInit } from '@nestjs/common';

import { AssignmentStore } from '#app/assignments/assignment-store.js';
import { dueSummaryTime, summaryDay, summaryText } from '#app/assignments/assignment-summary.js';
import { JobRunner } from '#app/monitor/job-runner.js';
import { TelegramNotifier } from '#app/notify/telegram-notifier.js';
import { kyivDay } from '#app/stats/stats-store.js';

const CHECK_INTERVAL_MS = 60_000;
// After a restart the network needs a moment, so the first check waits
const FIRST_CHECK_DELAY_MS = 30_000;

/** Twice a day (00:30 for the day that has ended, 16:00 for today so far, Kyiv time) sends the owner the summary of the changes. */
@Injectable()
export class AssignmentSummaryJob implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(AssignmentSummaryJob.name);
  private lastSentKey = '';
  private readonly runner = new JobRunner({
    name: 'AssignmentSummary',
    intervalMs: CHECK_INTERVAL_MS,
    firstRunDelayMs: FIRST_CHECK_DELAY_MS,
    run: (): Promise<unknown> => this.sendIfDue(new Date()),
  });

  constructor(
    private readonly store: AssignmentStore,
    private readonly notifier: TelegramNotifier,
  ) {}

  onModuleInit(): void {
    this.runner.start();
  }

  onModuleDestroy(): void {
    this.runner.stop();
  }

  async sendIfDue(moment: Date): Promise<boolean> {
    const until = dueSummaryTime(moment);
    const day = summaryDay(moment);
    if (until === undefined || this.lastSentKey === `${day} ${until}`) return false;
    const changes = (await this.store.readChanges()).filter((change) => kyivDay(new Date(change.at)) === day);
    const isSent = await this.notifier.send(summaryText({ day, until, changes }));
    this.logger.log(`Assignment summary for ${day} until ${until}: ${changes.length} changes, sent: ${isSent}`);
    if (isSent) this.lastSentKey = `${day} ${until}`;
    return isSent;
  }
}
