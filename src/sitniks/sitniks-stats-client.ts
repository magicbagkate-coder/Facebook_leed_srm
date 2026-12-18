import { Injectable } from '@nestjs/common';

import { appConfig } from '#app/config/app-config.js';
import { SitniksClient } from '#app/sitniks/sitniks-client.js';

/**
 * The same client for the background statistics, with its own key and its own queue of requests,
 * so the slow counting of chats does not take turns away from the urgent moving of chats.
 */
@Injectable()
export class SitniksStatsClient extends SitniksClient {
  protected override apiKey(): string {
    return appConfig.sitniksStatsApiKey ?? appConfig.sitniksApiKey;
  }

  /** The statistics are not urgent: a slower pace makes the shared request limit of Sitniks trip less often. */
  protected override gapMs(): number {
    return appConfig.statsRequestGapMs;
  }
}
