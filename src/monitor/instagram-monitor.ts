import { Injectable, Logger, OnModuleDestroy, OnModuleInit } from '@nestjs/common';

import { appConfig } from '#app/config/app-config.js';
import { moveChatTo, tagsForMove } from '#app/monitor/chat-mover.js';
import { isBotWaiting, needsChoiceFromBot, needsChoiceFromNew } from '#app/monitor/instagram-rules.js';
import { JobRunner } from '#app/monitor/job-runner.js';
import {
  BOT_FLOW_INTERVAL_MS,
  BOT_SCAN_DELAY_MS,
  INSTAGRAM_SOURCE,
  NEW_BOT_STATUS,
  NEW_BOT_TAG,
  NEWEST_MESSAGES,
  PRODUCT_STATUS,
  START_FLOW_INTERVAL_MS,
  WATCHED_STATUS,
} from '#app/monitor/monitor.constants.js';
import { reviewEach } from '#app/monitor/pass.js';
import { ReplyScan } from '#app/monitor/reply-scan.js';
import type { SitniksChat } from '#app/sitniks/sitniks.types.js';
import { SitniksClient } from '#app/sitniks/sitniks-client.js';

/**
 * Instagram rules:
 * 1. "Новий": our bot wrote last (price reply or "press here") and the client stayed silent -> "Новий БОТ" + tag "НБ".
 * 1b. "Новий": after the price button the client wrote a real reply and no manager answered -> "Вибір товару" + tag "НБ".
 * 2. "Новий БОТ": the client wrote or pressed something -> "Вибір товару" (tag "НБ" is added if missing).
 */
@Injectable()
export class InstagramMonitor implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(InstagramMonitor.name);
  private readonly botScan: ReplyScan;
  private readonly runners: JobRunner[] = [
    new JobRunner({
      name: 'InstagramStartFlow',
      intervalMs: START_FLOW_INTERVAL_MS,
      run: (): Promise<unknown> => this.moveSilentChats(),
    }),
    new JobRunner({
      name: 'InstagramBotFlow',
      intervalMs: BOT_FLOW_INTERVAL_MS,
      firstRunDelayMs: BOT_SCAN_DELAY_MS,
      lane: 'low',
      run: (): Promise<unknown> => this.moveRepliedChats(),
    }),
  ];

  constructor(private readonly sitniks: SitniksClient) {
    this.botScan = new ReplyScan({
      sitniks,
      logger: this.logger,
      status: NEW_BOT_STATUS,
      source: INSTAGRAM_SOURCE,
      review: (chat): Promise<boolean> => this.reviewReplied(chat),
    });
  }

  onModuleInit(): void {
    this.logger.log(`Instagram monitor started, dryRun=${appConfig.instagramDryRun}`);
    this.runners.forEach((runner) => runner.start());
  }

  onModuleDestroy(): void {
    this.runners.forEach((runner) => runner.stop());
  }

  /** Rule 1. Returns ids of chats that were (or would be) moved. */
  async moveSilentChats(): Promise<string[]> {
    const chats = await this.sitniks.listChats({
      status: WATCHED_STATUS,
      initialSource: INSTAGRAM_SOURCE,
    });
    const result = await reviewEach({
      chats,
      logger: this.logger,
      review: (chat) => this.reviewSilent(chat),
    });
    return result.movedIds;
  }

  /** Rule 2. Returns ids of chats that were (or would be) moved. */
  async moveRepliedChats(): Promise<string[]> {
    return this.botScan.run();
  }

  private async reviewSilent(chat: SitniksChat): Promise<boolean> {
    const messages = await this.sitniks.latestMessages({ chatId: chat.id, limit: NEWEST_MESSAGES });
    if (needsChoiceFromNew({ messages, userId: chat.userId })) {
      await this.moveChat({ chat, status: PRODUCT_STATUS });
      return true;
    }
    if (!isBotWaiting({ messages, userId: chat.userId, nowMs: Date.now() })) return false;
    await this.moveChat({ chat, status: NEW_BOT_STATUS });
    return true;
  }

  private async reviewReplied(chat: SitniksChat): Promise<boolean> {
    const messages = await this.sitniks.latestMessages({ chatId: chat.id, limit: NEWEST_MESSAGES });
    // The bot often answers a button press within seconds, so the client is not always the last sender
    if (!needsChoiceFromBot({ messages, userId: chat.userId })) return false;
    await this.moveChat({ chat, status: PRODUCT_STATUS });
    return true;
  }

  private async moveChat(options: { chat: SitniksChat; status: string }): Promise<void> {
    await moveChatTo({
      sitniks: this.sitniks,
      logger: this.logger,
      chat: options.chat,
      status: options.status,
      tags: tagsForMove({ sourceTag: NEW_BOT_TAG, status: options.status }),
      dryRun: appConfig.instagramDryRun,
    });
  }
}
