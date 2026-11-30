import { Injectable } from '@nestjs/common';

import { TelegramNotifier } from '#app/notify/telegram-notifier.js';
import {
  ALERT_STATUSES,
  type AlertKind,
  type AlertLevel,
  alertLevel,
  type AlertState,
  type AlertStatus,
  alertText,
  alertToSend,
  isAlertHour,
} from '#app/stats/alert-rules.js';
import type { StatsPoint } from '#app/stats/stats.types.js';
import { kyivHour } from '#app/stats/stats-store.js';

type CheckOptions = {
  // Measurements of today, oldest first
  points: StatsPoint[];
  nowMs: number;
};

type StatusCheckOptions = {
  points: StatsPoint[];
  nowMs: number;
  status: AlertStatus;
};

type RememberOptions = {
  status: AlertStatus;
  level: AlertLevel;
  kind: AlertKind | undefined;
  nowMs: number;
};

/** After every measurement tells the group when too many chats wait without an answer. */
@Injectable()
export class StatsAlerts {
  private readonly states = new Map<AlertStatus, AlertState>();

  constructor(private readonly notifier: TelegramNotifier) {}

  async check(options: CheckOptions): Promise<void> {
    for (const status of ALERT_STATUSES) await this.checkStatus({ ...options, status });
  }

  private async checkStatus(options: StatusCheckOptions): Promise<void> {
    if (!isAlertHour(kyivHour(new Date(options.nowMs)))) {
      // Outside the alert hours the state starts again, so the morning backlog is reported at 10:00
      this.states.delete(options.status);
      return;
    }
    const text = this.nextText(options);
    if (text) await this.notifier.sendAlert(text);
  }

  private nextText(options: StatusCheckOptions): string | undefined {
    const { status, nowMs } = options;
    const alertPoints = options.points.filter((point) => isAlertHour(kyivHour(new Date(point.at))));
    const level = alertLevel({ status, counts: alertPoints.map((point) => point[status].unanswered) });
    const kind = alertToSend({ previous: this.states.get(status), level, nowMs });
    this.remember({ status, level, kind, nowMs });
    const latest = alertPoints[alertPoints.length - 1];
    if (!kind || !latest) return undefined;
    return alertText({ kind, status, unanswered: latest[status].unanswered, total: latest[status].total });
  }

  private remember(options: RememberOptions): void {
    const sentAt = options.kind ? options.nowMs : (this.states.get(options.status)?.sentAt ?? 0);
    this.states.set(options.status, { level: options.level, sentAt });
  }
}
