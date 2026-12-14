import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { AssignmentStore } from '#app/assignments/assignment-store.js';
import { AssignmentSummaryJob } from '#app/assignments/assignment-summary-job.js';
import { appConfig } from '#app/config/app-config.js';
import type { TelegramNotifier } from '#app/notify/telegram-notifier.js';

describe('AssignmentSummaryJob', () => {
  let folder: string;
  const originalFile = appConfig.assignmentsFile;
  const sent: string[] = [];
  const notifier = {
    send: async (text: string): Promise<boolean> => {
      sent.push(text);
      return true;
    },
  } as unknown as TelegramNotifier;

  beforeEach(async () => {
    sent.length = 0;
    folder = await mkdtemp(join(tmpdir(), 'assign-'));
    appConfig.assignmentsFile = join(folder, 'assignments.jsonl');
  });

  afterEach(async () => {
    appConfig.assignmentsFile = originalFile;
    await rm(folder, { recursive: true, force: true });
  });

  it('tries again when Telegram did not take the summary', async () => {
    const store = new AssignmentStore();
    let isUp = false;
    const flaky = { send: async (): Promise<boolean> => isUp } as unknown as TelegramNotifier;
    const job = new AssignmentSummaryJob(store, flaky);
    expect(await job.sendIfDue(new Date('2026-12-14T14:01:00Z'))).toBe(false);
    isUp = true;
    expect(await job.sendIfDue(new Date('2026-12-14T14:02:00Z'))).toBe(true);
    expect(await job.sendIfDue(new Date('2026-12-14T14:03:00Z'))).toBe(false);
  });

  it('sends the summary once at the set times and not at other times', async () => {
    const store = new AssignmentStore();
    await store.appendChanges([{ at: '2026-12-14T10:00:00Z', chatId: 'a', client: 'c', from: 'Ольга', to: 'Аліна' }]);
    const job = new AssignmentSummaryJob(store, notifier);
    expect(await job.sendIfDue(new Date('2026-12-14T12:00:00Z'))).toBe(false);
    expect(await job.sendIfDue(new Date('2026-12-14T22:31:00Z'))).toBe(true);
    expect(await job.sendIfDue(new Date('2026-12-14T22:32:00Z'))).toBe(false);
    expect(sent).toHaveLength(1);
    expect(sent[0]).toContain('Всего смен: 1');
  });
});
