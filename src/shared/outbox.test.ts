import type { LiveClient, LiveGame, SeatUpdateRequest } from '@torontomegaempires/megagames-client';
import { createLiveClient, LiveApiError } from '@torontomegaempires/megagames-client';
import { createMockLiveApi } from '@torontomegaempires/megagames-client/mock';
import { beforeEach, describe, expect, it } from 'vitest';
import type { OutboxSeat, StorageLike } from './outbox';
import { Outbox } from './outbox';

/** A phone's localStorage: survives "reloads" (new Outbox instances on the same storage). */
function memoryStorage(): StorageLike & { data: Map<string, string> } {
  const data = new Map<string, string>();
  return {
    data,
    getItem: (k) => data.get(k) ?? null,
    setItem: (k, v) => void data.set(k, v),
    removeItem: (k) => void data.delete(k),
  };
}

/** The mock API behind a connection that can drop, as a phone's does at the table. */
function setup() {
  const mock = createMockLiveApi();
  const net = { offline: false, sent: [] as string[] };
  const client = createLiveClient({
    baseUrl: 'http://mock.test',
    retries: 0,
    sleep: async () => {},
    fetch: async (input, init) => {
      if (net.offline) throw new TypeError('Failed to fetch');
      const req = new Request(input, init);
      if (req.method !== 'GET') net.sent.push(`${req.method} ${new URL(req.url).pathname}`);
      return mock.fetch(req);
    },
  });
  return { mock, net, client };
}

const update = (cities: number): SeatUpdateRequest => ({ state: { cities }, cities, score: cities });

async function startGame(client: LiveClient) {
  const made = await client.createGame({ edition: 'the-west', playerCount: 4, seat: { name: 'Ann', nation: 'Rome', ...update(0) } });
  const joined = await client.joinGame(made.game.code, { name: 'Bo', nation: 'Egypt', ...update(0) });
  const host: OutboxSeat = { code: made.game.code, seat: made.seat!, token: made.seatToken!, creatorToken: made.creatorToken };
  const player: OutboxSeat = { code: made.game.code, seat: joined.seat, token: joined.token };
  return { host, player };
}

const seatIn = (game: LiveGame, seat: number) => game.seats.find((s) => s.seat === seat)!;

describe('offline queue', () => {
  let t: ReturnType<typeof setup>;
  let storage: ReturnType<typeof memoryStorage>;
  beforeEach(() => {
    t = setup();
    storage = memoryStorage();
  });

  it('keeps saves made without signal and sends them once the connection is back', async () => {
    const { player } = await startGame(t.client);
    const box = new Outbox(t.client, storage);
    box.start(player, update(0));
    t.net.offline = true;

    expect(box.saveSeat(player, update(1))).toBe(true);
    const out = await box.flush(player);
    expect(out.kind).toBe('waiting');
    expect(out.kind === 'waiting' && out.error.retryable).toBe(true);
    expect(box.pending(player)).toBe(1);

    t.net.offline = false;
    const sent = await box.flush(player);
    expect(sent.kind).toBe('sent');
    expect(box.pending(player)).toBe(0);
    expect(seatIn((await t.client.getGame(player.code)), player.seat).cities).toBe(1);
  });

  it('does not queue a save that is the same as the last one', async () => {
    const { player } = await startGame(t.client);
    const box = new Outbox(t.client, storage);
    box.start(player, update(0));
    expect(box.saveSeat(player, update(0))).toBe(false);
    expect(box.saveSeat(player, update(2))).toBe(true);
    expect(box.saveSeat(player, update(2))).toBe(false);
  });

  it('survives a reload: a new queue on the same storage sends what the old one held', async () => {
    const { player } = await startGame(t.client);
    t.net.offline = true;
    const before = new Outbox(t.client, storage);
    before.start(player, null);
    before.saveSeat(player, update(3));
    await before.flush(player);

    const after = new Outbox(t.client, storage);
    expect(after.pending(player)).toBe(1);
    expect(after.saveSeat(player, update(3))).toBe(false); // already queued before the reload
    t.net.offline = false;
    expect((await after.flush(player)).kind).toBe('sent');
    expect(seatIn(await t.client.getGame(player.code), player.seat).cities).toBe(3);
  });

  it('forgets a queue that belongs to another seat', async () => {
    const { host, player } = await startGame(t.client);
    t.net.offline = true;
    const box = new Outbox(t.client, storage);
    box.saveSeat(player, update(4));
    expect(box.pending(player)).toBe(1);
    expect(box.pending(host)).toBe(0);
  });

  it('sends in order: saves, then the end of the game; nothing after the end', async () => {
    const { host } = await startGame(t.client);
    const box = new Outbox(t.client, storage);
    box.start(host, null);
    t.net.offline = true;
    box.saveSeat(host, update(5));
    box.finish(host);
    expect(box.saveSeat(host, update(6))).toBe(false);
    expect(box.finishing(host)).toBe(true);
    expect(box.pending(host)).toBe(2);

    t.net.offline = false;
    t.net.sent = [];
    const out = await box.flush(host);
    expect(out.kind).toBe('sent');
    expect(t.net.sent).toEqual([`PUT /api/v1/games/${host.code}/seats/${host.seat}`, `POST /api/v1/games/${host.code}/finish`]);
    const game = await t.client.getGame(host.code);
    expect(game.status).toBe('finished');
    expect(seatIn(game, host.seat).cities).toBe(5);
  });

  it('a later save replaces one still waiting, so the server gets the newest seat with fewer requests', async () => {
    const { player } = await startGame(t.client);
    const box = new Outbox(t.client, storage);
    box.start(player, null);
    t.net.offline = true;
    for (let c = 1; c <= 5; c++) box.saveSeat(player, update(c));
    expect(box.pending(player)).toBe(1);
    t.net.offline = false;
    t.net.sent = [];
    await box.flush(player);
    expect(t.net.sent).toHaveLength(1);
    expect(seatIn(await t.client.getGame(player.code), player.seat).cities).toBe(5);
  });

  it('a save made while another is on its way is sent after it', async () => {
    const { player } = await startGame(t.client);
    let release = () => {};
    const gate = new Promise<void>((r) => (release = r));
    const slow: Pick<LiveClient, 'updateSeat' | 'finishGame'> = {
      updateSeat: async (...args) => {
        await gate;
        return t.client.updateSeat(...args);
      },
      finishGame: t.client.finishGame,
    };
    const box = new Outbox(slow, storage);
    box.start(player, null);
    box.saveSeat(player, update(1));
    const flushing = box.flush(player);
    box.saveSeat(player, update(2)); // while the first is in flight
    release();
    expect((await flushing).kind).toBe('sent');
    expect(box.pending(player)).toBe(0);
    expect(seatIn(await t.client.getGame(player.code), player.seat).cities).toBe(2);
  });

  it('drops saves the server will no longer take once the game has ended, and says how many', async () => {
    const { host, player } = await startGame(t.client);
    const box = new Outbox(t.client, storage);
    box.start(player, null);
    t.net.offline = true;
    box.saveSeat(player, update(7));
    t.net.offline = false;
    await t.client.finishGame(host.code, host.creatorToken!);

    const out = await box.flush(player);
    expect(out).toMatchObject({ kind: 'ended', dropped: 1 });
    expect(box.pending(player)).toBe(0);
  });

  it('reports the seat lost when the host removed it, and clears the queue', async () => {
    const { host, player } = await startGame(t.client);
    const box = new Outbox(t.client, storage);
    box.start(player, null);
    await t.client.removeSeat(host.code, player.seat, host.creatorToken!);
    box.saveSeat(player, update(1));
    const out = await box.flush(player);
    expect(out).toMatchObject({ kind: 'lost', status: 403 });
    expect(storage.data.size).toBe(0);
  });

  it('reports the game lost when it no longer exists', async () => {
    const { host, player } = await startGame(t.client);
    await t.client.abandonGame(host.code, host.creatorToken!);
    const box = new Outbox(t.client, storage);
    box.saveSeat(player, update(1));
    expect(await box.flush(player)).toMatchObject({ kind: 'lost', status: 404 });
  });

  it('keeps sharing the score without the Advance list when the server refuses an Advance', async () => {
    const bodies: SeatUpdateRequest[] = [];
    const fake: Pick<LiveClient, 'updateSeat' | 'finishGame'> = {
      updateSeat: async (_c, _s, _t, body) => {
        bodies.push(body);
        if (body.advances) throw new LiveApiError(422, 'One of those Advances isn’t in this game’s edition.');
        return { asOf: new Date().toISOString() } as LiveGame;
      },
      finishGame: async () => ({}) as LiveGame,
    };
    const seat: OutboxSeat = { code: 'ABCD', seat: 2, token: 'x' };
    const box = new Outbox(fake, storage);
    box.saveSeat(seat, { ...update(1), advances: [{ advance: 'pottery' }] });
    expect((await box.flush(seat)).kind).toBe('sent');
    box.saveSeat(seat, { ...update(2), advances: [{ advance: 'pottery' }] });
    await box.flush(seat);
    expect(bodies.map((b) => !!b.advances)).toEqual([true, false, false]);
  });

  it('drops a save the server refuses for good, and says why', async () => {
    const fake: Pick<LiveClient, 'updateSeat' | 'finishGame'> = {
      updateSeat: async () => {
        throw new LiveApiError(400, 'score must be a whole number.');
      },
      finishGame: async () => ({}) as LiveGame,
    };
    const seat: OutboxSeat = { code: 'ABCD', seat: 2, token: 'x' };
    const box = new Outbox(fake, storage);
    box.saveSeat(seat, update(1));
    expect(await box.flush(seat)).toEqual({ kind: 'sent', game: null, refused: 'score must be a whole number.' });
    expect(box.pending(seat)).toBe(0);
  });

  it('says when the server refused to end the game, so the phone can explain why', async () => {
    const fake: Pick<LiveClient, 'updateSeat' | 'finishGame'> = {
      updateSeat: async () => ({}) as LiveGame,
      finishGame: async () => {
        throw new LiveApiError(403, 'That token doesn’t allow this.');
      },
    };
    const seat: OutboxSeat = { code: 'ABCD', seat: 1, token: 'x', creatorToken: 'y' };
    const box = new Outbox(fake, storage);
    box.finish(seat);
    expect(await box.flush(seat)).toEqual({ kind: 'sent', game: null, refused: 'That token doesn’t allow this.', finishRefused: true });
    expect(box.finishing(seat)).toBe(false);
  });

  it('waits after a rate limit instead of dropping the save', async () => {
    const fake: Pick<LiveClient, 'updateSeat' | 'finishGame'> = {
      updateSeat: async () => {
        throw new LiveApiError(429, 'Limit is 60 writes a minute.', { retryAfter: 20 });
      },
      finishGame: async () => ({}) as LiveGame,
    };
    const seat: OutboxSeat = { code: 'ABCD', seat: 2, token: 'x' };
    const box = new Outbox(fake, storage);
    box.saveSeat(seat, update(1));
    const out = await box.flush(seat);
    expect(out.kind).toBe('waiting');
    expect(out.kind === 'waiting' && out.error.retryAfter).toBe(20);
    expect(box.pending(seat)).toBe(1);
  });

  describe('turn checkpoints', () => {
    const cp = (turn: number, score = 10) => ({ turn, phase: 'ast' as const, cities: 2, population: 20, treasury: 5, astPos: turn + 1, score });
    const withCp = (cities: number, turn: number, score?: number): SeatUpdateRequest => ({ ...update(cities), checkpoint: cp(turn, score) });

    it('sends a checkpoint once, not again with every later save', async () => {
      const { player } = await startGame(t.client);
      const box = new Outbox(t.client, storage);
      box.start(player, update(0));
      expect(box.saveSeat(player, withCp(1, 1))).toBe(true);
      await box.flush(player);
      // The same checkpoint with nothing else changed is not a new save.
      expect(box.saveSeat(player, withCp(1, 1))).toBe(false);
      expect(box.saveSeat(player, withCp(2, 1))).toBe(true);
      const waiting = JSON.parse(storage.data.get('megatracker:outbox')!).ops[0].body;
      expect(waiting).not.toHaveProperty('checkpoint');
      await box.flush(player);
      expect(t.mock.checkpoints(player.code, player.seat)).toEqual([cp(1)]);
    });

    it('keeps a waiting checkpoint when a later save replaces its save', async () => {
      const { player } = await startGame(t.client);
      const box = new Outbox(t.client, storage);
      box.start(player, update(0));
      t.net.offline = true;
      box.saveSeat(player, withCp(1, 1));
      box.saveSeat(player, withCp(2, 1));
      expect(box.pending(player)).toBe(1);
      t.net.offline = false;
      await box.flush(player);
      expect(t.mock.checkpoints(player.code, player.seat)).toEqual([cp(1)]);
      expect(seatIn((await t.client.getGame(player.code)), player.seat).cities).toBe(2);
    });

    it('sends every turn ended without signal, and a corrected one in place of the first', async () => {
      const { player } = await startGame(t.client);
      const box = new Outbox(t.client, storage);
      box.start(player, update(0));
      t.net.offline = true;
      box.saveSeat(player, withCp(1, 1));
      box.saveSeat(player, withCp(2, 2));
      // Fixing turn 2 before it went out replaces it rather than queuing both.
      box.saveSeat(player, withCp(2, 2, 30));
      expect(box.pending(player)).toBe(2);
      t.net.offline = false;
      const reloaded = new Outbox(t.client, storage);
      await reloaded.flush(player);
      expect(t.mock.checkpoints(player.code, player.seat)).toEqual([cp(1), cp(2, 30)]);
    });
  });
});
