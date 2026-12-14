import { Injectable, Logger } from '@nestjs/common';

import { appConfig } from '#app/config/app-config.js';

const TELEGRAM_API_URL = 'https://api.telegram.org';
const SEND_TIMEOUT_MS = 10_000;
// Pauses before the second and the third attempt
const RETRY_PAUSES_MS = [3_000, 15_000];
const HTTP_SERVER_ERROR = 500;
const HTTP_TOO_MANY_REQUESTS = 429;

type AttemptResult = 'sent' | 'retry' | 'refused';

function wait(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function describe(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/** Sends a short text in Telegram. It never throws: a failed notification must not stop the monitors. */
@Injectable()
export class TelegramNotifier {
  retryPausesMs = RETRY_PAUSES_MS;
  private readonly logger = new Logger(TelegramNotifier.name);

  isConfigured(): boolean {
    return Boolean(appConfig.telegramBotToken && appConfig.telegramChatId);
  }

  /** Writes to the owner. Returns true when Telegram accepted the message. */
  async send(text: string): Promise<boolean> {
    return this.post(appConfig.telegramChatId, text);
  }

  /** Writes to the alert group (or to the owner when no group is set). */
  async sendAlert(text: string): Promise<boolean> {
    return this.post(appConfig.telegramAlertChatId ?? appConfig.telegramChatId, text);
  }

  /** Up to 3 attempts: a network failure or a server error of Telegram is tried again, a refusal (wrong token or chat) is not. */
  /** Writes to the alert group only when it is set; true also means there is no group, so there is nothing to send. */
  async sendToGroupIfSet(text: string): Promise<boolean> {
    return appConfig.telegramAlertChatId ? this.post(appConfig.telegramAlertChatId, text) : true;
  }

  private async post(chatId: string | undefined, text: string): Promise<boolean> {
    if (!appConfig.telegramBotToken || !chatId) return false;
    for (const pause of [0, ...this.retryPausesMs]) {
      await wait(pause);
      const result = await this.attempt(chatId, text);
      if (result !== 'retry') return result === 'sent';
    }
    return false;
  }

  private async attempt(chatId: string, text: string): Promise<AttemptResult> {
    try {
      const response = await fetch(`${TELEGRAM_API_URL}/bot${appConfig.telegramBotToken}/sendMessage`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ chat_id: chatId, text }),
        signal: AbortSignal.timeout(SEND_TIMEOUT_MS),
      });
      if (response.ok) return 'sent';
      this.logger.warn(`Telegram answered with HTTP ${response.status}`);
      return response.status >= HTTP_SERVER_ERROR || response.status === HTTP_TOO_MANY_REQUESTS ? 'retry' : 'refused';
    } catch (error) {
      this.logger.warn(`Telegram message was not sent: ${describe(error)}`);
      return 'retry';
    }
  }
}
