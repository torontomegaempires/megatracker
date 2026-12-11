// The offline queue: a seat's saves (and the host ending the game) wait here, in this phone's
// storage, until the server has them. Saves go out in order, one at a time, and survive a reload.
import type { LiveClient, LiveGame, SeatUpdateRequest } from '@torontomegaempires/megagames-client';
import { LiveApiError } from '@torontomegaempires/megagames-client';

export type OutboxOp = { kind: 'update'; body: SeatUpdateRequest } | { kind: 'finish' };

/** The seat the queue sends for. Tokens stay on this phone. */
export interface OutboxSeat {
  code: string;
  seat: number;
  token: string;
  creatorToken?: string;
}

interface Stored {
  code: string;
  seat: number;
  ops: OutboxOp[];
  /** The last save queued (JSON), so an unchanged seat isn't queued again. */
  last: string | null;
  /** The server refused this game's Advance list once: later saves leave it out. */
  noAdvances?: boolean;
  /** The last turn checkpoint queued (JSON), so it is sent once rather than with every save. */
  checkpoint?: string | null;
}

export type FlushOutcome =
  /**
   * Everything was sent; `game` is the newest view the server answered with, if any. `refused`
   * is the server's reason when it turned something down for good (it was dropped);
   * `finishRefused` says the end of the game was one of them.
   */
  | { kind: 'sent'; game: LiveGame | null; refused?: string; finishRefused?: boolean }
  /** The server couldn't be reached (or was busy): the rest waits for the next try. */
  | { kind: 'waiting'; pending: number; error: LiveApiError }
  /** The game has ended: saves still queued were dropped, as the server takes no more. */
  | { kind: 'ended'; dropped: number; game: LiveGame | null }
  /** The seat or the game is gone (removed by the host, or the game no longer exists). */
  | { kind: 'lost'; status: number; message: string };

export interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

export const OUTBOX_KEY = 'megatracker:outbox';

const empty = (seat: OutboxSeat): Stored => ({ code: seat.code, seat: seat.seat, ops: [], last: null });

/** A save with its Advance list left out, for editions or lists the server won't take. */
const withoutAdvances = (body: SeatUpdateRequest): SeatUpdateRequest => {
  const { advances: _drop, ...rest } = body;
  return rest;
};

const withoutCheckpoint = (body: SeatUpdateRequest): SeatUpdateRequest => {
  const { checkpoint: _drop, ...rest } = body;
  return rest;
};

/** Mega Games keeps one checkpoint per turn and phase: a later one for the same pair replaces it. */
const sameCheckpoint = (a: NonNullable<SeatUpdateRequest['checkpoint']>, b: NonNullable<SeatUpdateRequest['checkpoint']>) =>
  a.turn === b.turn && a.phase === b.phase;

export class Outbox {
  private flushing: Promise<FlushOutcome> | null = null;

  constructor(
    private readonly client: Pick<LiveClient, 'updateSeat' | 'finishGame'>,
    private readonly storage: StorageLike | null,
    private readonly key = OUTBOX_KEY,
  ) {}

  private memory: Stored | null = null;

  private read(seat: OutboxSeat): Stored {
    let s = this.memory;
    if (this.storage) {
      try {
        const raw = this.storage.getItem(this.key);
        s = raw ? (JSON.parse(raw) as Stored) : null;
      } catch {
        // Unreadable storage: keep what this page holds.
      }
    }
    return s && s.code === seat.code && s.seat === seat.seat && Array.isArray(s.ops) ? s : empty(seat);
  }

  private write(s: Stored | null) {
    this.memory = s;
    if (!this.storage) return;
    try {
      if (s) this.storage.setItem(this.key, JSON.stringify(s));
      else this.storage.removeItem(this.key);
    } catch {
      // Storage full or blocked: the queue lasts for this page only.
    }
  }

  /** How many saves (and a pending end of game) are waiting. */
  pending(seat: OutboxSeat): number {
    return this.read(seat).ops.length;
  }

  /** Whether the host's end of the game is waiting to be sent. */
  finishing(seat: OutboxSeat): boolean {
    return this.read(seat).ops.some((o) => o.kind === 'finish');
  }

  /** Starts a fresh queue for a seat the server already holds `sent` for (just created or joined). */
  start(seat: OutboxSeat, sent: SeatUpdateRequest | null) {
    this.write({ ...empty(seat), last: sent ? JSON.stringify(withoutCheckpoint(sent)) : null, checkpoint: sent?.checkpoint ? JSON.stringify(sent.checkpoint) : null });
  }

  clear() {
    this.write(null);
  }

  /**
   * Queues a save of the whole seat. Returns false when it is the same as the last one queued.
   * Each save holds the whole seat, so one waiting right before it is replaced: the server would
   * end up in the same state, with fewer requests. A save after the game's end is ignored.
   */
  saveSeat(seat: OutboxSeat, body: SeatUpdateRequest): boolean {
    const s = this.read(seat);
    if (s.ops.some((o) => o.kind === 'finish')) return false;
    // A checkpoint goes out once: saves after it leave it out until a new one is recorded.
    const checkpoint = body.checkpoint ? JSON.stringify(body.checkpoint) : null;
    const fresh = checkpoint !== null && checkpoint !== (s.checkpoint ?? null);
    const rest = withoutCheckpoint(body);
    const json = JSON.stringify(rest);
    if (json === s.last && !fresh) return false;
    let next: SeatUpdateRequest = fresh ? { ...rest, checkpoint: body.checkpoint } : rest;
    const waiting = s.ops.at(-1);
    if (waiting?.kind === 'update') {
      const held = waiting.body.checkpoint;
      // Replacing the waiting save must not lose its checkpoint: carry it over, unless this save
      // has one for another turn or phase, which then waits behind it.
      if (held && !next.checkpoint) next = { ...next, checkpoint: held };
      if (held && next.checkpoint && !sameCheckpoint(held, next.checkpoint)) s.ops.push({ kind: 'update', body: next });
      else s.ops[s.ops.length - 1] = { kind: 'update', body: next };
    } else {
      s.ops.push({ kind: 'update', body: next });
    }
    s.last = json;
    if (fresh) s.checkpoint = checkpoint;
    this.write(s);
    return true;
  }

  /** Queues the end of the game, after any saves still waiting. Only the host's phone can. */
  finish(seat: OutboxSeat) {
    const s = this.read(seat);
    if (!s.ops.some((o) => o.kind === 'finish')) s.ops.push({ kind: 'finish' });
    this.write(s);
  }

  /** Sends what is waiting, in order. Calls made while a flush runs share it. */
  flush(seat: OutboxSeat): Promise<FlushOutcome> {
    this.flushing ??= this.run(seat).finally(() => {
      this.flushing = null;
    });
    return this.flushing;
  }

  private async run(seat: OutboxSeat): Promise<FlushOutcome> {
    let game: LiveGame | null = null;
    let refused: string | undefined;
    let finishRefused = false;
    for (;;) {
      const s = this.read(seat);
      const op = s.ops[0];
      if (!op) {
        if (!refused) return { kind: 'sent', game };
        return finishRefused ? { kind: 'sent', game, refused, finishRefused } : { kind: 'sent', game, refused };
      }
      try {
        if (op.kind === 'update') {
          const body = s.noAdvances ? withoutAdvances(op.body) : op.body;
          game = await this.client.updateSeat(seat.code, seat.seat, seat.token, body);
        } else {
          if (!seat.creatorToken) throw new LiveApiError(403, 'Only the host can end the game.');
          game = await this.client.finishGame(seat.code, seat.creatorToken);
        }
        this.done(seat, op);
      } catch (e) {
        const err = e instanceof LiveApiError ? e : new LiveApiError(0, e instanceof Error ? e.message : 'Can’t reach Mega Games.');
        if (err.retryable) return { kind: 'waiting', pending: this.read(seat).ops.length, error: err };
        if (err.status === 409) {
          // The game has ended: the server takes no more saves.
          const dropped = this.read(seat).ops.filter((o) => o.kind === 'update').length;
          this.write({ ...this.read(seat), ops: [] });
          return { kind: 'ended', dropped, game };
        }
        if (op.kind === 'update' && err.status === 422 && op.body.advances && !s.noAdvances) {
          // Mega Games doesn't know one of these Advances: keep sharing the score without the list.
          this.write({ ...this.read(seat), noAdvances: true });
          continue;
        }
        if (err.status === 404 || (err.status === 403 && op.kind === 'update')) {
          this.clear();
          return { kind: 'lost', status: err.status, message: err.message };
        }
        // Any other refusal can't succeed by trying again: drop this one and carry on.
        refused = err.message;
        if (op.kind === 'finish') finishRefused = true;
        this.done(seat, op);
      }
    }
  }

  /** Removes a sent operation, unless it was replaced by a newer save meanwhile. */
  private done(seat: OutboxSeat, op: OutboxOp) {
    const s = this.read(seat);
    if (s.ops[0] && JSON.stringify(s.ops[0]) === JSON.stringify(op)) s.ops.shift();
    this.write(s);
  }
}
