type OwnMove = {
  status: string;
  atMs: number;
};

type OwnMoveQuery = {
  chatId: string;
  status: string;
  sinceMs: number;
};

const KEEP_MS = 86_400_000;
const moves = new Map<string, OwnMove>();

function forgetOldMoves(nowMs: number): void {
  for (const [chatId, move] of moves) {
    if (nowMs - move.atMs > KEEP_MS) moves.delete(chatId);
  }
}

/** Remembers a move made by this service, so the watcher does not take it for a manual one. */
export function noteOwnMove(chatId: string, status: string): void {
  const nowMs = Date.now();
  forgetOldMoves(nowMs);
  moves.set(chatId, { status, atMs: nowMs });
}

export function isOwnMove(query: OwnMoveQuery): boolean {
  const move = moves.get(query.chatId);
  return move !== undefined && move.status === query.status && move.atMs >= query.sinceMs;
}
