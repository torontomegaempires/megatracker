import { ADVANCE_SLUG_PATTERN, createLiveClient } from '@torontomegaempires/megagames-client';
import { createMockLiveApi } from '@torontomegaempires/megagames-client/mock';
import { describe, expect, it } from 'vitest';
import type { BlockId } from '../data';
import { BLOCKS, RULES } from '../data';
import type { SeatSnapshot } from '../engine/standings';
import { standings } from '../engine/standings';
import type { SeatSetup } from './megagames';
import { advanceInput, advanceSlug, blockOfEdition, claimUrl, EDITION, gamePageUrl, playerCountOf, progressOf, seatCap, seatUpdate, toTableView, totalWith } from './megagames';
import { newGame, reducer } from '../engine/game';

const snap = (over: Partial<SeatSnapshot> = {}): SeatSnapshot => ({ owned: [], cities: 0, astPosition: 1, buildings: null, ...over });
const west: SeatSetup = { block: 'west', astMode: 'expert', playerCount: 7 };
const owned = RULES.we.advances.slice(0, 3).map((a) => a.name);

describe('credit choices sent to Mega Games', () => {
  it('splits free credits into creditChoice, and tokens given up, gained or exchanged into creditTokens', () => {
    expect(advanceInput('west', 'Monument', { green: 20 })).toEqual({ advance: 'monument', creditChoice: { green: 20 } });
    expect(advanceInput('fareast', 'The Four Arts', { green: 10, yellow: 10, red: 10, blue: 10, orange: -10 })).toEqual({
      advance: 'the-four-arts',
      creditChoice: { green: 10, yellow: 10, red: 10, blue: 10 },
      creditTokens: { orange: -10 },
    });
    expect(advanceInput('fesouth', 'Mechanical Clock', { red: 20 })).toEqual({ advance: 'mechanical-clock', creditTokens: { red: 20 } });
    expect(advanceInput('fareast', 'Esoteric Doctrine', { blue: 10, red: -10 })).toEqual({ advance: 'esoteric-doctrine', creditTokens: { blue: 10, red: -10 } });
    expect(advanceInput('fareast', 'Esoteric Doctrine', { blue: 0, red: 0 })).toEqual({ advance: 'esoteric-doctrine' });
    expect(advanceInput('west', 'Pottery', undefined)).toEqual({ advance: 'pottery' });
  });

  it("sends a held card's picks with the seat's Advances", () => {
    const update = seatUpdate({ ...west, block: 'fareast' }, snap({ owned: ['Literature'], creditPicks: { Literature: { red: 5 } } }), 9);
    expect(update.advances).toEqual([{ advance: 'literature', creditChoice: { red: 5 } }]);
  });
});

describe('Mega Games mapping', () => {
  it('makes room for the top of a player-count range and reads it back as the same choice', () => {
    for (const block of Object.keys(BLOCKS) as BlockId[]) {
      for (const { value } of BLOCKS[block].playerCounts) {
        expect(seatCap(block, value)).toBeGreaterThanOrEqual(value);
        expect(playerCountOf(block, seatCap(block, value))).toBe(value);
      }
    }
    expect(seatCap('west', 7)).toBe(8);
    expect(seatCap('fareast', 6)).toBe(6);
    expect(seatCap('fareast', 7)).toBe(8);
    expect(seatCap('fareast', 9)).toBe(11);
    expect(seatCap('fenorth', 5)).toBe(5);
    expect(seatCap('mega', 15)).toBe(15);
    expect(seatCap('silk3', 30)).toBe(30);
  });

  it('shares a North or South game as The Far East, which reads back as The Far East', () => {
    expect(EDITION.fenorth).toBe('the-far-east');
    expect(EDITION.fesouth).toBe('the-far-east');
    expect(blockOfEdition('the-far-east')).toBe('fareast');
  });

  it('reads a shared North or South game back as that box and player count, from the host’s seat', async () => {
    const mock = createMockLiveApi();
    const api = createLiveClient({ baseUrl: 'http://mock.test', fetch: mock.fetch });
    const north: SeatSetup = { block: 'fenorth', astMode: 'basic', playerCount: 3 };
    const made = await api.createGame({
      edition: EDITION.fenorth,
      playerCount: seatCap('fenorth', 3),
      seat: { name: 'Ann', nation: 'Mongol', ...seatUpdate(north, snap(), 0) },
    });
    expect(made.game.edition.slug).toBe('the-far-east');
    expect(toTableView(made.game)).toMatchObject({ block: 'fenorth', playerCount: 3 });
    // A host that names a game outside the edition is ignored.
    const odd = await api.createGame({ edition: EDITION.west, seat: { name: 'Bo', nation: 'Rome', ...seatUpdate(west, snap(), 0) } });
    const host = odd.game.seats[0];
    const wrong = { ...odd.game, seats: [{ ...host, state: { ...host.state, block: 'fenorth' } }] };
    expect(toTableView(wrong)!.block).toBe('west');
    // A plain Far East game says nothing about a box.
    expect(seatUpdate({ ...north, block: 'fareast', playerCount: 6 }, snap(), 0).state).not.toHaveProperty('block');
  });

  it('turns every Advance name into a slug Mega Games accepts', () => {
    for (const a of [...RULES.we.advances, ...RULES.fe.advances]) expect(advanceSlug(a.name)).toMatch(ADVANCE_SLUG_PATTERN);
    expect(advanceSlug('Drama and Poetry')).toBe('drama-and-poetry');
  });

  it('sends the Advance list for every game', () => {
    expect(seatUpdate(west, snap({ owned }), 9).advances).toHaveLength(3);
    const farEast = RULES.fe.advances.slice(0, 2).map((a) => a.name);
    for (const block of ['fareast', 'fenorth', 'fesouth'] as const) {
      expect(seatUpdate({ ...west, block }, snap({ owned: farEast }), 9).advances).toEqual(farEast.map((name) => ({ advance: advanceSlug(name) })));
    }
    expect(seatUpdate({ ...west, block: 'mega' }, snap({ owned }), 9).advances).toHaveLength(3);
  });

  it('scores a game from Mega Games with Megatracker’s rules, taking the A.S.T. guide from the host', async () => {
    const mock = createMockLiveApi();
    const api = createLiveClient({ baseUrl: 'http://mock.test', fetch: mock.fetch });
    const hostSnap = snap({ owned, cities: 4, astPosition: 3 });
    const made = await api.createGame({
      edition: EDITION.west,
      playerCount: seatCap('west', 7),
      seat: { name: 'Ann', nation: 'Rome', ...seatUpdate(west, hostSnap, 0) },
    });
    // A seat saved by something other than Megatracker: scored from what Mega Games holds.
    const joined = await api.joinGame(made.game.code, { name: 'Bo', nation: 'Egypt', cities: 2, astPos: 2, advances: [{ advance: 'pottery' }] });

    const v = toTableView(joined.game)!;
    expect(v).toMatchObject({ code: made.game.code, block: 'west', playerCount: 7, astMode: 'expert', status: 'active' });
    const expected = standings('west', 'expert', [
      { id: 'Rome', name: 'Ann', nation: 'Rome', snapshot: hostSnap },
      { id: 'Egypt', name: 'Bo', nation: 'Egypt', snapshot: snap({ owned: ['Pottery'], cities: 2, astPosition: 2 }) },
    ], 7);
    expect(v.standings.map((r) => [r.nation, r.rank, r.score.total])).toEqual(expected.map((r) => [r.nation, r.rank, r.score.total]));
    expect(v.standings.find((r) => r.nation === 'Rome')).toMatchObject({ host: true, seat: made.seat });

    const done = await api.finishGame(made.game.code, made.creatorToken);
    expect(toTableView(done)!.status).toBe('ended');
  });

  it('reads the game’s name, date, visibility and group when Mega Games sends them', async () => {
    const mock = createMockLiveApi();
    const api = createLiveClient({ baseUrl: 'http://mock.test', fetch: mock.fetch });
    const made = await api.createGame({ edition: EDITION.west, seat: { name: 'Ann', nation: 'Rome', ...seatUpdate(west, snap(), 0) } });
    // The mock names and dates games, as Mega Games does.
    expect(toTableView(made.game)!.name).toMatch(/^\S+ \S+$/);
    expect(toTableView(made.game)!.playedOn).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    // An older Mega Games sends none of them, or calls every game 'Live game'.
    const { playedOn: _p, isPublic: _i, ...old } = made.game;
    expect(toTableView({ ...old, name: 'Live game' } as typeof made.game)).toMatchObject({ name: null, playedOn: null, isPublic: null, group: null });

    const group = { slug: 'toronto', name: 'Toronto Mega Empires' };
    const v = toTableView({ ...made.game, name: 'Gilded Trireme', playedOn: '2026-12-02', isPublic: false, inGroup: true, group } as typeof made.game)!;
    expect(v).toMatchObject({ name: 'Gilded Trireme', playedOn: '2026-12-02', isPublic: false, group });
    expect(gamePageUrl(v)).toBe(`https://megagames.torontomegaempires.com/g/toronto/live/${made.game.code}`);
    expect(gamePageUrl({ ...v, group: null })).toBeNull();
    expect(claimUrl('KQ3R', 'tok')).toBe('https://megagames.torontomegaempires.com/claim/KQ3R#tok');
  });

  it('leaves out games for editions Megatracker doesn’t track', async () => {
    const mock = createMockLiveApi({ editions: { 'some-other': { name: 'Other', minPlayers: 2, maxPlayers: 4 } } });
    const api = createLiveClient({ baseUrl: 'http://mock.test', fetch: mock.fetch });
    const made = await api.createGame({ edition: 'some-other' });
    expect(toTableView(made.game)).toBeNull();
  });

  it('gives the solo Late Iron Age bonus only while no one else has reached it', async () => {
    const mock = createMockLiveApi();
    const api = createLiveClient({ baseUrl: 'http://mock.test', fetch: mock.fetch });
    const made = await api.createGame({ edition: EDITION.west, seat: { name: 'Ann', nation: 'Rome', ...seatUpdate(west, snap(), 0) } });
    const me = snap({ astPosition: 16 });
    const alone = totalWith(made.game, made.seat!, west, me);
    expect(alone).toBe(75 + 5);

    const joined = await api.joinGame(made.game.code, { name: 'Bo', nation: 'Egypt', ...seatUpdate(west, snap({ astPosition: 16 }), 75) });
    expect(totalWith(joined.game, made.seat!, west, me)).toBe(75);
  });
});

describe('turns sent to Mega Games', () => {
  const board = (tokens: number, treasury: number) => {
    const g = newGame('west', 5);
    return { ...g, board: { ...g.board, tokens, cities: 3 }, funding: { ...g.funding, treasury } };
  };
  const endTurn = (g: ReturnType<typeof board>, at: string, astPosition = g.board.astPosition + 1) =>
    reducer(g, { type: 'endTurn', astPosition, score: 20, at });

  it('sends population, treasury and turn, and no checkpoint before a turn has ended', () => {
    const p = progressOf(board(30, 8));
    expect(p).toEqual({ population: 30, treasury: 8, turn: 1, checkpoint: null });
    expect(seatUpdate(west, snap(), 0, p)).toMatchObject({ population: 30, treasury: 8, turn: 1 });
    expect(seatUpdate(west, snap(), 0, p)).not.toHaveProperty('checkpoint');
    expect(seatUpdate(west, snap(), 0)).not.toHaveProperty('turn');
  });

  it('sends the checkpoint recorded last, without its time', () => {
    let g = endTurn(board(30, 8), '2026-12-11T20:00:00Z');
    g = endTurn(g, '2026-12-11T20:30:00Z');
    expect(progressOf(g)).toMatchObject({ turn: 3, checkpoint: { turn: 2, phase: 'ast', cities: 3, population: 30, treasury: 8, astPos: 3, score: 20 } });
    expect(progressOf(g).checkpoint).not.toHaveProperty('at');
    // Going back to fix turn 1 makes its new checkpoint the latest.
    g = endTurn(reducer(g, { type: 'setTurn', turn: 1 }), '2026-12-11T21:00:00Z', 2);
    expect(progressOf(g).checkpoint).toMatchObject({ turn: 1, astPos: 2 });
  });

  it('sends the checkpoint for a phase of the turn when it is the latest', () => {
    const score = () => 7;
    let g = reducer(board(30, 8), { type: 'recordPhase', phase: 'tax', at: '2026-12-11T20:00:00Z', score });
    expect(progressOf(g).checkpoint).toEqual({ turn: 1, phase: 'tax', cities: 3, population: 30, treasury: 8, astPos: 1, score: 7 });
    g = reducer(g, { type: 'recordPhase', phase: 'census', at: '2026-12-11T20:01:00Z', score });
    g = reducer(g, { type: 'recordPhase', phase: 'cities', at: '2026-12-11T20:02:00Z', score });
    expect(progressOf(g).checkpoint).toMatchObject({ turn: 1, phase: 'cities' });
    // Every phase is kept apart for the turn; one done again replaces its earlier figures.
    g = reducer(g, { type: 'setBoard', board: { cities: 4 } });
    g = reducer(g, { type: 'recordPhase', phase: 'tax', at: '2026-12-11T20:03:00Z', score });
    expect(g.turns.map((c) => c.phase)).toEqual(['census', 'cities', 'tax']);
    expect(progressOf(g).checkpoint).toMatchObject({ phase: 'tax', cities: 4 });
  });

  it('keeps numbers inside the ranges Mega Games takes', () => {
    expect(progressOf(board(30, 400))).toMatchObject({ treasury: 55 });
  });

  it('records the checkpoint and the seat’s turn on Mega Games', async () => {
    const mock = createMockLiveApi();
    const api = createLiveClient({ baseUrl: 'http://mock.test', fetch: mock.fetch });
    const made = await api.createGame({ edition: EDITION.west, seat: { name: 'Ann', nation: 'Rome', ...seatUpdate(west, snap(), 0, progressOf(board(30, 8))) } });
    const g = endTurn(board(30, 8), '2026-12-11T20:00:00Z');
    const saved = await api.updateSeat(made.game.code, made.seat!, made.seatToken!, seatUpdate(west, snap(), 20, progressOf(g)));
    expect(mock.checkpoints(made.game.code, made.seat!)).toEqual([{ turn: 1, phase: 'ast', cities: 3, population: 30, treasury: 8, astPos: 2, score: 20 }]);
    const v = toTableView(saved)!;
    expect(v.standings[0].turn).toBe(2);
    // This phone's own row shows its turn before the server has it.
    expect(toTableView(saved, { seat: made.seat!, snapshot: snap(), turn: 3 })!.standings[0].turn).toBe(3);
  });

  it('shares each seat’s census with the table, through the seat’s saved state', async () => {
    const mock = createMockLiveApi();
    const api = createLiveClient({ baseUrl: 'http://mock.test', fetch: mock.fetch });
    const made = await api.createGame({ edition: EDITION.west, seat: { name: 'Ann', nation: 'Rome', ...seatUpdate(west, snap({ census: { turn: 2, count: 31 } }), 0) } });
    const joined = await api.joinGame(made.game.code, { name: 'Bo', nation: 'Egypt', ...seatUpdate(west, snap({ census: { turn: 2, count: 400 } }), 0) });
    const v = toTableView(joined.game)!;
    expect(v.standings.find((r) => r.nation === 'Rome')!.census).toEqual({ turn: 2, count: 31 });
    // Kept within the 55 tokens a player has.
    expect(v.standings.find((r) => r.nation === 'Egypt')!.census).toEqual({ turn: 2, count: 55 });
  });
});
