import { ADVANCE_SLUG_PATTERN, createLiveClient } from '@torontomegaempires/megagames-client';
import { createMockLiveApi } from '@torontomegaempires/megagames-client/mock';
import { describe, expect, it } from 'vitest';
import type { BlockId } from '../data';
import { BLOCKS, RULES } from '../data';
import type { SeatSnapshot } from '../engine/standings';
import { standings } from '../engine/standings';
import type { SeatSetup } from './megagames';
import { advanceSlug, blockOfEdition, claimUrl, EDITION, gamePageUrl, playerCountOf, seatCap, seatUpdate, toTableView, totalWith } from './megagames';

const snap = (over: Partial<SeatSnapshot> = {}): SeatSnapshot => ({ owned: [], cities: 0, astPosition: 1, buildings: null, ...over });
const west: SeatSetup = { block: 'west', astMode: 'expert', playerCount: 7 };
const owned = RULES.we.advances.slice(0, 3).map((a) => a.name);

describe('Mega Games mapping', () => {
  it('makes room for the top of a player-count range and reads it back as the same choice', () => {
    for (const block of Object.keys(BLOCKS) as BlockId[]) {
      for (const { value } of BLOCKS[block].playerCounts) {
        expect(seatCap(block, value)).toBeGreaterThanOrEqual(value);
        expect(playerCountOf(block, seatCap(block, value))).toBe(value);
      }
    }
    expect(seatCap('west', 7)).toBe(8);
    expect(seatCap('fareast', 9)).toBe(11);
    expect(seatCap('fenorth', 5)).toBe(5);
    expect(seatCap('mega', 15)).toBe(18);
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

  it('sends the Advance list only for editions Mega Games has a catalogue for', () => {
    expect(seatUpdate(west, snap({ owned }), 9).advances).toHaveLength(3);
    expect(seatUpdate({ ...west, block: 'fareast' }, snap({ owned }), 9).advances).toBeUndefined();
    expect(seatUpdate({ ...west, block: 'mega' }, snap({ owned }), 9).advances).toBeUndefined();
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
    ]);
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
