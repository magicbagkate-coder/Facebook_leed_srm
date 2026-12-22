import { Injectable } from '@nestjs/common';

import { appConfig } from '#app/config/app-config.js';
import type { SitniksChat } from '#app/sitniks/sitniks.types.js';
import { SitniksClient } from '#app/sitniks/sitniks-client.js';

const STATS_MAX_ATTEMPTS = 6;

/**
 * The same client for the background statistics, with its own key and its own queue of requests,
 * so the slow counting of chats does not take turns away from the urgent moving of chats.
 */
@Injectable()
export class SitniksStatsClient extends SitniksClient {
  async getChat(chatId: string): Promise<SitniksChat> {
    return this.getJson<SitniksChat>({ method: 'GET', path: `/chats/${chatId}` });
  }

  protected override apiKey(): string {
    return appConfig.sitniksStatsApiKey ?? appConfig.sitniksApiKey;
  }

  /** Nothing is urgent here, so a request may wait out several blocks instead of failing the whole pass. */
  protected override maxAttempts(): number {
    return STATS_MAX_ATTEMPTS;
  }

  protected override proxyUrl(): string | undefined {
    return appConfig.sitniksStatsProxyUrl ?? appConfig.sitniksProxyUrl;
  }

  protected override isBackground(): boolean {
    return true;
  }

  /** The statistics are not urgent: a slower pace makes the shared request limit of Sitniks trip less often. */
  protected override gapMs(): number {
    return appConfig.statsRequestGapMs;
  }
}
