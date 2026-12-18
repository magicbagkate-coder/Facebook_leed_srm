/**
 * The urgent jobs (moving chats) and the background jobs (statistics, manager watcher) share one request limit of Sitniks.
 * When an urgent request is refused with 429, background requests stay quiet for a while to leave the limit to the urgent ones.
 */
let lastUrgentRefusalAt = 0;

export function noteUrgentRefusal(): void {
  lastUrgentRefusalAt = Date.now();
}

/** How long a background request must still wait until the urgent jobs had no refusal for quietMs. */
export function msUntilUrgentQuiet(quietMs: number): number {
  return Math.max(0, lastUrgentRefusalAt + quietMs - Date.now());
}
