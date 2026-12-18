import { Injectable, Logger, OnModuleDestroy, OnModuleInit } from '@nestjs/common';

import { AssignmentStore } from '#app/assignments/assignment-store.js';
import { dueSummaryTime, summaryDay, summaryText } from '#app/assignments/assignment-summary.js';
import { appConfig } from '#app/config/app-config.js';
import { JobRunner } from '#app/monitor/job-runner.js';
import { TelegramNotifier } from '#app/notify/telegram-notifier.js';
import { kyivDay } from '#app/stats/stats-store.js';

const CHECK_INTERVAL_MS = 60_000;
// After a restart the network needs a moment, so the first check waits
const FIRST_CHECK_DELAY_MS = 30_000;

/** Twice a day (00:30 for the day that has ended, 16:00 for today so far, Kyiv time) sends the owner and the alert group the summary of the changes. */
@Injectable()
export class AssignmentSummaryJob implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(AssignmentSummaryJob.name);
  private readonly delivered = new Set<string>();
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
    if (!appConfig.backgroundChecksEnabled) return;
    this.runner.start();
  }

  onModuleDestroy(): void {
    this.runner.stop();
  }

  /** Sends to the owner and to the alert group; each place gets the summary once, a failed place is tried again in the next minute. */
  async sendIfDue(moment: Date): Promise<boolean> {
    const until = dueSummaryTime(moment);
    const day = summaryDay(moment);
    const places = [
      { key: `${day} ${until} owner`, send: (text: string): Promise<boolean> => this.notifier.send(text) },
      { key: `${day} ${until} group`, send: (text: string): Promise<boolean> => this.notifier.sendToGroupIfSet(text) },
    ].filter((place) => !this.delivered.has(place.key));
    if (until === undefined || places.length === 0) return false;
    const changes = (await this.store.readChanges()).filter((change) => kyivDay(new Date(change.at)) === day);
    const text = summaryText({ day, until, changes });
    for (const place of places) {
      if (await place.send(text)) this.delivered.add(place.key);
    }
    this.logger.log(`Assignment summary for ${day} until ${until}: ${changes.length} changes, not delivered yet: ${places.filter((place) => !this.delivered.has(place.key)).length}`);
    return places.every((place) => this.delivered.has(place.key));
  }
}
