import type { CreateGameRequest } from '@torontomegaempires/megagames-client';
import { createLiveClient } from '@torontomegaempires/megagames-client';
import { createMockLiveApi } from '@torontomegaempires/megagames-client/mock';
import { describe, expect, it } from 'vitest';
import type { SeatSnapshot } from '../engine/standings';
import { BLOCKS } from '../data';
import { newGame } from '../engine/game';
import { turnStep } from '../engine/sequence';
import { carriesOn } from '../state/shared';
import { freeNations, hostChoosesFirst, lobbyPlayers, nationChoices, turnSeats } from './lobby';
import { boxOfBlock, seatUpdate, toTableView } from './megagames';

const snap: SeatSnapshot = { owned: [], cities: 0, astPosition: 1, buildings: null };
const open = async (request: CreateGameRequest) => {
  const api = createLiveClient({ baseUrl: 'http://mock.test', fetch: createMockLiveApi().fetch });
  const made = await api.createGame({ lobby: true, ...request });
  return { api, made, code: made.game.code, view: async () => toTableView(await api.getGame(made.game.code))! };
};

describe('a shared game’s lobby', () => {
  it('lists everyone in the order they joined, with the nations chosen so far', async () => {
    const { api, made, code, view } = await open({ edition: 'the-west', playerCount: 6, seat: { name: 'Ann' } });
    const bo = await api.joinGame(code, { name: 'Bo' });
    await api.joinGame(code, { name: 'Cy' });
    await api.chooseNation(code, bo.seat, bo.token, { nation: 'Rome' });
    const v = await view();
    expect(v).toMatchObject({ lobby: true, status: 'active', playerCount: 6 });
    expect(lobbyPlayers(v)).toEqual([
      { seat: 1, name: 'Ann', host: true, nation: null },
      { seat: 2, name: 'Bo', host: false, nation: 'Rome' },
      { seat: 3, name: 'Cy', host: false, nation: null },
    ]);
    await api.chooseNation(code, 1, made.seatToken!, { nation: 'Egypt' });
    expect(toTableView(await api.startGame(code, made.creatorToken))).toMatchObject({ lobby: false, waiting: [{ seat: 3, name: 'Cy' }] });
  });

  it('starts without nations, and the table’s turn waits for whoever is still choosing', async () => {
    const { api, made, code, view } = await open({ edition: 'the-west', playerCount: 6, seat: { name: 'Ann' } });
    const bo = await api.joinGame(code, { name: 'Bo' });
    await api.startGame(code, made.creatorToken);
    expect(await view()).toMatchObject({ lobby: false, status: 'active', standings: [], waiting: [{ name: 'Ann' }, { name: 'Bo' }] });
    await api.chooseNation(code, bo.seat, bo.token, { nation: 'Rome', ...seatUpdate({ block: 'west', astMode: 'basic', playerCount: 6 }, { ...snap, ended: 1 }, 0), turn: 1 });
    const step = turnStep(turnSeats(await view()), bo.seat, 1, true);
    expect(step).toMatchObject({ kind: 'wait', waiting: [{ seat: 1, label: 'Ann' }] });
    // Not even Ann's own phone moves on, until the host does so or she chooses and ends the turn.
    expect(turnStep(turnSeats(await view()), 1, 1, false).kind).toBe('wait');
    await api.chooseNation(code, 1, made.seatToken!, { nation: 'Egypt', ...seatUpdate({ block: 'west', astMode: 'basic', playerCount: 6 }, { ...snap, ended: 1 }, 0), turn: 1 });
    expect(turnStep(turnSeats(await view()), bo.seat, 1, true)).toEqual({ kind: 'advance', forced: false });
  });

  it('reads a game from a Mega Games without lobbies as started', async () => {
    const { made } = await open({ edition: 'the-west', seat: { name: 'Ann', nation: 'Rome' } });
    const { lobby: _l, waiting: _w, ...old } = made.game;
    expect(toTableView(old as typeof made.game)).toMatchObject({ lobby: false, waiting: [] });
  });

  it('offers the nations nobody else has, and your own', async () => {
    const { api, made, code, view } = await open({ edition: 'the-west', playerCount: 6, seat: { name: 'Ann', nation: 'Rome' } });
    const bo = await api.joinGame(code, { name: 'Bo', nation: 'Egypt' });
    const civs = async (seat: number, host: boolean) => nationChoices(await view(), { seat, host, block: 'west', playerCount: 6 }, false).map((n) => n.civ);
    expect(await civs(bo.seat, false)).toContain('Egypt');
    expect(await civs(bo.seat, false)).not.toContain('Rome');
    expect(await civs(made.seat!, true)).toContain('Rome');
    expect(freeNations('west', 6, ['rome', 'Egypt']).map((n) => n.civ)).toHaveLength(7);
  });

  it('keeps a host sharing the game on their phone to nations with its Advances', async () => {
    const { view } = await open({ edition: 'mega-empires', combination: 'east-far-east', playerCount: 14, seat: { name: 'Ann' } });
    const v = await view();
    const host = { seat: 1, host: true, block: 'silkfe', playerCount: 14 } as const;
    const all = nationChoices(v, { ...host, block: 'silk' }, false).map((n) => n.civ);
    const own = nationChoices(v, host, true).map((n) => n.civ);
    expect(own).toContain('Ming');
    expect(own.length).toBeLessThan(all.length);
    expect(carriesOn(newGame('silkfe', 14), v, 'Ming')).toBe(true);
    expect(carriesOn(newGame('silkfe', 14), v, all.find((c) => !own.includes(c))!)).toBe(false);
    expect(carriesOn(null, v, 'Ming')).toBe(false);
  });

  it('knows the box and A.S.T. of a small Far East game before the host has a nation', async () => {
    const { view } = await open({ edition: 'the-far-east', box: boxOfBlock('fesouth'), astMode: 'expert', playerCount: 4, seat: { name: 'Ann' } });
    const v = await view();
    expect(v).toMatchObject({ block: 'fesouth', playerCount: 4, astMode: 'expert', astKnown: true, boxUnknown: false });
    expect(hostChoosesFirst(v, { host: false })).toBeNull();
    expect(nationChoices(v, { seat: 2, host: false, block: 'fareast', playerCount: 4 }, false).map((n) => n.id).sort()).toEqual([...BLOCKS.fesouth.nations!].sort());
    expect(boxOfBlock('fenorth')).toBe('north');
    expect(boxOfBlock('fareast')).toBeUndefined();
  });

  it('has the host choose first where only their seat says which Far East box is played', async () => {
    const { api, made, code, view } = await open({ edition: 'the-far-east', playerCount: 4, seat: { name: 'Ann' } });
    expect(hostChoosesFirst(await view(), { host: false })).toBe('Ann');
    expect(hostChoosesFirst(await view(), { host: true })).toBeNull();
    expect((await view()).playerCount).toBe(4);
    await api.chooseNation(code, 1, made.seatToken!, { nation: 'Mongol', ...seatUpdate({ block: 'fenorth', astMode: 'basic', playerCount: 4 }, snap, 0) });
    const v = await view();
    expect(hostChoosesFirst(v, { host: false })).toBeNull();
    expect(nationChoices(v, { seat: 2, host: false, block: 'fareast', playerCount: 4 }, false)).toHaveLength(4);
  });
});
