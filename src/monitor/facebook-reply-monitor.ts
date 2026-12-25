import { Injectable, Logger, OnModuleDestroy, OnModuleInit } from '@nestjs/common';

import { appConfig } from '#app/config/app-config.js';
import { moveChatTo, tagsForMove } from '#app/monitor/chat-mover.js';
import { needsChoiceFromBot } from '#app/monitor/instagram-rules.js';
import { JobRunner } from '#app/monitor/job-runner.js';
import {
  BOT_FLOW_INTERVAL_MS,
  FACEBOOK_SOURCE,
  FACEBOOK_TAG,
  NEWEST_MESSAGES,
  PRODUCT_STATUS,
  REPLY_SCAN_DELAY_MS,
  TARGET_STATUS,
} from '#app/monitor/monitor.constants.js';
import { ReplyScan } from '#app/monitor/reply-scan.js';
import type { SitniksChat } from '#app/sitniks/sitniks.types.js';
import { SitniksClient } from '#app/sitniks/sitniks-client.js';

/**
 * Facebook chats in "Фейсбук": when the client writes in direct ("бажаю замовити",
 * "побачити інші моделі", anything), the chat moves to "Вибір товару".
 * Webhooks react at once; a scan every 5 minutes is the fallback.
 */
@Injectable()
export class FacebookReplyMonitor implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(FacebookReplyMonitor.name);
  private readonly scan: ReplyScan;
  private readonly runner = new JobRunner({
    name: 'FacebookReplyScan',
    intervalMs: BOT_FLOW_INTERVAL_MS,
    firstRunDelayMs: REPLY_SCAN_DELAY_MS,
    lane: 'low',
    run: (): Promise<unknown> => this.moveRepliedChats(),
  });

  constructor(private readonly sitniks: SitniksClient) {
    this.scan = new ReplyScan({
      sitniks,
      logger: this.logger,
      status: TARGET_STATUS,
      source: FACEBOOK_SOURCE,
      review: (chat): Promise<boolean> => this.reviewReplied(chat),
    });
  }

  onModuleInit(): void {
    this.runner.start();
  }

  onModuleDestroy(): void {
    this.runner.stop();
  }

  /** Returns ids of chats that were (or would be) moved. */
  async moveRepliedChats(): Promise<string[]> {
    return this.scan.run();
  }

  private async reviewReplied(chat: SitniksChat): Promise<boolean> {
    const messages = await this.sitniks.latestMessages({ chatId: chat.id, limit: NEWEST_MESSAGES });
    // The bot often answers a button press within seconds, so the client is not always the last sender
    if (!needsChoiceFromBot({ messages, userId: chat.userId })) return false;
    await this.moveChat(chat);
    return true;
  }

  /** The webhook already says that the client wrote in direct, so no extra check is needed. */
  async reviewReply(chat: SitniksChat): Promise<void> {
    try {
      await this.moveChat(chat);
    } catch (error) {
      this.logger.error(error instanceof Error ? error.message : String(error));
    }
  }

  private async moveChat(chat: SitniksChat): Promise<void> {
    await moveChatTo({
      sitniks: this.sitniks,
      logger: this.logger,
      chat,
      status: PRODUCT_STATUS,
      tags: tagsForMove({ sourceTag: FACEBOOK_TAG, status: PRODUCT_STATUS }),
      dryRun: appConfig.dryRun,
    });
  }
}
