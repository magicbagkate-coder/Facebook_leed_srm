import { Injectable } from '@nestjs/common';
import { appendFile, mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import { dirname } from 'node:path';

import { appConfig } from '#app/config/app-config.js';
import type { ChatCache, StatsPoint } from '#app/stats/stats.types.js';

const KYIV_TIME_ZONE = 'Europe/Kyiv';

/** The calendar day of a moment in Kyiv, as YYYY-MM-DD. */
export function kyivDay(moment: Date): string {
  return new Intl.DateTimeFormat('sv-SE', { timeZone: KYIV_TIME_ZONE }).format(moment);
}

/** The hour (0-23) of a moment in Kyiv. */
export function kyivHour(moment: Date): number {
  const parts = new Intl.DateTimeFormat('en-GB', { timeZone: KYIV_TIME_ZONE, hour: '2-digit', hourCycle: 'h23' });
  return Number(parts.format(moment));
}

/** Keeps every measurement as one JSON line in a file (the project has no database). */
@Injectable()
export class StatsStore {
  async append(point: StatsPoint): Promise<void> {
    await mkdir(dirname(appConfig.statsFile), { recursive: true });
    await appendFile(appConfig.statsFile, `${JSON.stringify(point)}\n`, 'utf8');
  }

  /** Measurements of one Kyiv day, oldest first. */
  async readDay(day: string): Promise<StatsPoint[]> {
    const points = await this.readAll();
    return points.filter((point) => kyivDay(new Date(point.at)) === day);
  }

  /** The remembered newest messages of the chats; empty when the file is missing or damaged. */
  async readCache(): Promise<ChatCache> {
    try {
      return JSON.parse(await readFile(appConfig.statsCacheFile, 'utf8')) as ChatCache;
    } catch {
      return {};
    }
  }

  /** Written to a temporary file first, so a stop in the middle never leaves a half-written cache. */
  async saveCache(cache: ChatCache): Promise<void> {
    const temporary = `${appConfig.statsCacheFile}.tmp`;
    await mkdir(dirname(appConfig.statsCacheFile), { recursive: true });
    await writeFile(temporary, JSON.stringify(cache), 'utf8');
    await rename(temporary, appConfig.statsCacheFile);
  }

  private async readAll(): Promise<StatsPoint[]> {
    try {
      const text = await readFile(appConfig.statsFile, 'utf8');
      return text
        .split('\n')
        .filter((line) => line.trim() !== '')
        .map((line) => JSON.parse(line) as StatsPoint);
    } catch {
      return [];
    }
  }
}
