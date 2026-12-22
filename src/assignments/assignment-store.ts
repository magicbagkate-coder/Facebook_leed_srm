import { Injectable } from '@nestjs/common';
import { appendFile, mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';

import type { AssignmentChange, HoldersByChat } from '#app/assignments/assignment-rules.js';
import type { ChatReturn } from '#app/assignments/return-finder.js';
import { appConfig } from '#app/config/app-config.js';

const HOLDERS_FILE_NAME = 'assignment-holders.json';
const RETURNS_FILE_NAME = 'returns.jsonl';

function holdersFile(): string {
  return join(dirname(appConfig.assignmentsFile), HOLDERS_FILE_NAME);
}

/** Keeps every change of the responsible manager as one JSON line, and the last known managers in a small file. */
@Injectable()
export class AssignmentStore {
  async appendChanges(changes: AssignmentChange[]): Promise<void> {
    if (changes.length === 0) return;
    await mkdir(dirname(appConfig.assignmentsFile), { recursive: true });
    const lines = changes.map((change) => `${JSON.stringify(change)}\n`).join('');
    await appendFile(appConfig.assignmentsFile, lines, 'utf8');
  }

  /** Chats moved by hand from "Вибір товару" back to a bot status, one JSON line each. */
  async appendReturns(returns: ChatReturn[]): Promise<void> {
    if (returns.length === 0) return;
    const file = join(dirname(appConfig.assignmentsFile), RETURNS_FILE_NAME);
    await mkdir(dirname(file), { recursive: true });
    await appendFile(file, returns.map((item) => `${JSON.stringify(item)}\n`).join(''), 'utf8');
  }

  async readChanges(): Promise<AssignmentChange[]> {
    try {
      const text = await readFile(appConfig.assignmentsFile, 'utf8');
      return text
        .split('\n')
        .filter((line) => line.trim() !== '')
        .map((line) => JSON.parse(line) as AssignmentChange);
    } catch {
      return [];
    }
  }

  async readHolders(): Promise<HoldersByChat> {
    try {
      return JSON.parse(await readFile(holdersFile(), 'utf8')) as HoldersByChat;
    } catch {
      return {};
    }
  }

  async saveHolders(holders: HoldersByChat): Promise<void> {
    await mkdir(dirname(holdersFile()), { recursive: true });
    await writeFile(holdersFile(), JSON.stringify(holders), 'utf8');
  }
}
