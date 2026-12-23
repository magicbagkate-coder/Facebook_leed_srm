import { Controller, Get, Header, NotFoundException, Param, Query } from '@nestjs/common';

import { AssignmentStore } from '#app/assignments/assignment-store.js';
import { returnedAt } from '#app/assignments/return-outcome.js';
import { appConfig } from '#app/config/app-config.js';
import type { ReturnRow, StatsPoint } from '#app/stats/stats.types.js';
import { STATS_PAGE_HTML } from '#app/stats/stats-page.js';
import { kyivDay, StatsStore } from '#app/stats/stats-store.js';

const DAY_PATTERN = /^\d{4}-\d{2}-\d{2}$/;

function wantedDay(day?: string): string {
  return day && DAY_PATTERN.test(day) ? day : kyivDay(new Date());
}

/** A private page with the chart of the day. The token in the address is the same secret as for the webhook. */
@Controller('stats')
export class StatsController {
  constructor(
    private readonly store: StatsStore,
    private readonly assignments: AssignmentStore,
  ) {}

  @Get(':token')
  @Header('Content-Type', 'text/html; charset=utf-8')
  page(@Param('token') token: string): string {
    this.checkToken(token);
    return STATS_PAGE_HTML;
  }

  @Get(':token/points')
  async points(@Param('token') token: string, @Query('day') day?: string): Promise<StatsPoint[]> {
    this.checkToken(token);
    return this.store.readDay(wantedDay(day));
  }

  /** The chats returned by hand to a bot status on that day, except those a manager has already put back. */
  @Get(':token/returns')
  async returns(@Param('token') token: string, @Query('day') day?: string): Promise<ReturnRow[]> {
    this.checkToken(token);
    const wanted = wantedDay(day);
    const all = await this.assignments.readReturns();
    return all
      .filter((item) => item.restoredBy !== 'manager')
      .map((item) => ({ at: returnedAt(item), status: item.status, chatId: item.chatId }))
      .filter((row) => kyivDay(new Date(row.at)) === wanted);
  }

  private checkToken(token: string): void {
    if (token !== appConfig.webhookToken) throw new NotFoundException();
  }
}
