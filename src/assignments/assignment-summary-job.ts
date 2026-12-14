import { Injectable, Logger, OnModuleDestroy, OnModuleInit } from '@nestjs/common';

import { AssignmentStore } from '#app/assignments/assignment-store.js';
import { isSummaryTime, summaryDay, summaryText } from '#app/assignments/assignment-summary.js';
import { JobRunner } from '#app/monitor/job-runner.js';
import { TelegramNotifier } from '#app/notify/telegram-notifier.js';
import { kyivDay } from '#app/stats/stats-store.js';

const CHECK_INTERVAL_MS = 60_000;

/** Every night at 00:30 Kyiv time sends the owner the summary of the day that has just ended. */
@Injectable()
export class AssignmentSummaryJob implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(AssignmentSummaryJob.name);
  private lastSentDay = '';
  private readonly runner = new JobRunner({
    name: 'AssignmentSummary',
    intervalMs: CHECK_INTERVAL_MS,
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
    const day = summaryDay(moment);
    if (!isSummaryTime(moment) || this.lastSentDay === day) return false;
    this.lastSentDay = day;
    const changes = (await this.store.readChanges()).filter((change) => kyivDay(new Date(change.at)) === day);
    const isSent = await this.notifier.send(summaryText({ day, changes }));
    this.logger.log(`Assignment summary for ${day}: ${changes.length} changes, sent: ${isSent}`);
    return isSent;
  }
}
