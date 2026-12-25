import { jest } from '@jest/globals';
import { Logger } from '@nestjs/common';

import { ReplyScan } from '#app/monitor/reply-scan.js';
import type { ListChatsOptions, SitniksChat } from '#app/sitniks/sitniks.types.js';
import { SitniksClient } from '#app/sitniks/sitniks-client.js';

type Setup = {
  scan: ReplyScan;
  chats: SitniksChat[];
  reviewed: string[];
  toMove: Set<string>;
  failing: Set<string>;
};

const START_MS = Date.parse('2026-12-25T10:00:00Z');
const MINUTE_MS = 60_000;

function buildChat(id: string, minutesAgo: number): SitniksChat {
  return {
    id,
    initialSource: 'instagram',
    ownerName: 'Page',
    userId: 'u',
    userName: id,
    status: 'Новий БОТ',
    tags: [],
    lastMessageCreatedAt: new Date(Date.now() - minutesAgo * MINUTE_MS).toISOString(),
  };
}

/** The fake CRM returns only the chats with messages after startDate, like the real one. */
function buildSetup(): Setup {
  const chats: SitniksChat[] = [];
  const reviewed: string[] = [];
  const toMove = new Set<string>();
  const failing = new Set<string>();
  const sitniks = {
    listChats: async (options: ListChatsOptions): Promise<SitniksChat[]> =>
      chats.filter((chat) => (chat.lastMessageCreatedAt ?? '') >= (options.startDate ?? '')),
  };
  const scan = new ReplyScan({
    sitniks: sitniks as unknown as SitniksClient,
    logger: new Logger('Test'),
    status: 'Новий БОТ',
    source: 'instagram',
    review: async (chat): Promise<boolean> => {
      reviewed.push(chat.id);
      if (failing.has(chat.id)) throw new Error('404');
      return toMove.has(chat.id);
    },
  });
  return { scan, chats, reviewed, toMove, failing };
}

function passMinutes(minutes: number): void {
  jest.setSystemTime(Date.now() + minutes * MINUTE_MS);
}

describe('ReplyScan', () => {
  beforeEach(() => {
    jest.useFakeTimers({ now: START_MS });
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  it('finds within an hour a chat that was put into the status by hand hours after the reply', async () => {
    const { scan, chats, reviewed, toMove } = buildSetup();
    await scan.run();
    chats.push(buildChat('by-hand', 180));
    toMove.add('by-hand');
    passMinutes(5);
    expect(await scan.run()).toEqual([]);
    passMinutes(55);
    expect(await scan.run()).toEqual(['by-hand']);
    expect(reviewed).toEqual(['by-hand']);
  });

  it('does not read a judged chat again until a new message arrives', async () => {
    const { scan, chats, reviewed } = buildSetup();
    chats.push(buildChat('a', 5));
    await scan.run();
    passMinutes(5);
    await scan.run();
    passMinutes(60);
    await scan.run();
    expect(reviewed).toEqual(['a']);
    chats[0] = buildChat('a', 2);
    await scan.run();
    expect(reviewed).toEqual(['a', 'a']);
  });

  it('looks once more at a chat with a message of the last minute', async () => {
    const { scan, chats, reviewed } = buildSetup();
    chats.push(buildChat('just-now', 0));
    await scan.run();
    passMinutes(5);
    await scan.run();
    passMinutes(5);
    await scan.run();
    expect(reviewed).toEqual(['just-now', 'just-now']);
  });

  it('reads the fresh chats first and the older ones in batches of 20', async () => {
    const { scan, chats, reviewed } = buildSetup();
    for (let index = 0; index < 45; index += 1) chats.push(buildChat(`old-${index}`, 60 + index));
    chats.push(buildChat('fresh', 3));
    await scan.run();
    expect(reviewed).toHaveLength(21);
    expect(reviewed[0]).toBe('fresh');
    passMinutes(5);
    await scan.run();
    expect(reviewed).toHaveLength(41);
    passMinutes(5);
    await scan.run();
    expect(new Set(reviewed).size).toBe(46);
    expect(reviewed).toHaveLength(46);
  });

  it('tries a failed chat again on the next pass', async () => {
    const { scan, chats, reviewed, failing, toMove } = buildSetup();
    chats.push(buildChat('broken', 5));
    failing.add('broken');
    toMove.add('broken');
    await scan.run();
    failing.clear();
    passMinutes(5);
    expect(await scan.run()).toEqual(['broken']);
    expect(reviewed).toEqual(['broken', 'broken']);
  });
});
