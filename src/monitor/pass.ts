import type { Logger } from '@nestjs/common';

import type { SitniksChat } from '#app/sitniks/sitniks.types.js';

type ReviewEachOptions = {
  chats: SitniksChat[];
  logger: Logger;
  review: (chat: SitniksChat) => Promise<boolean>;
};

export type PassResult = {
  movedIds: string[];
  failedCount: number;
};

/**
 * Reviews every chat of a pass. An error in one chat is logged and does not stop the others.
 * `review` returns true when the chat was (or would be) moved.
 */
export async function reviewEach(options: ReviewEachOptions): Promise<PassResult> {
  const movedIds: string[] = [];
  let failedCount = 0;
  for (const chat of options.chats) {
    try {
      if (await options.review(chat)) movedIds.push(chat.id);
    } catch (error) {
      failedCount += 1;
      const reason = error instanceof Error ? error.message : String(error);
      options.logger.error(`Chat ${chat.id} (${chat.userName}) failed: ${reason}`);
    }
  }
  return { movedIds, failedCount };
}
