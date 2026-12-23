import { describe, expect, it } from 'vitest';
import { RULES } from '../data';
import { newGame, reducer } from './game';
import type { SeatSnapshot } from './standings';
import { ageOfSpace, astMove, astTrack, cleanSnapshot, qualifiedAge, scoreSeat, snapshotOf, standings, tradeBlock } from './standings';

const we = RULES.we.advances;
const byPrice = (min: number, max: number) => we.filter((a) => a.price >= min && a.price <= max);
const names = (list: { name: string }[], n: number) => list.slice(0, n).map((a) => a.name);

const snap = (over: Partial<SeatSnapshot> = {}): SeatSnapshot => ({ owned: [], cities: 0, astPosition: 1, buildings: null, ...over });
const seat = (nation: string, over: Partial<SeatSnapshot> = {}) => ({ id: nation, name: nation, nation, snapshot: snap(over) });

describe('shared game scores', () => {
  it('adds Advance VP, cities and 5 for each A.S.T. space moved', () => {
    const owned = [...names(byPrice(0, 99), 2), ...names(byPrice(100, 199), 1), ...names(byPrice(200, 999), 1)];
    const s = scoreSeat('west', 'basic', snap({ owned, cities: 6, astPosition: 17 }));
    expect(s.advances).toEqual({ vp1: 2, vp3: 1, vp6: 1 });
    expect(s.advanceVP).toBe(11);
    expect(s.astVP).toBe(80);
    expect(s.total).toBe(11 + 6 + 80);
  });

  it('matches a recorded game: 80 Advance VP, 6 cities, A.S.T. 17, own and control the historic building', () => {
    const owned = [...names(byPrice(0, 99), 17), ...names(byPrice(100, 199), 9), ...names(byPrice(200, 999), 6)];
    const buildings = { civ: 'rome', owned: 'rome', controlled: ['rome'] };
    const s = scoreSeat('west', 'basic', snap({ owned, cities: 6, astPosition: 17, buildings }));
    expect(s.advanceVP).toBe(80);
    expect(s.buildingVP).toBe(5);
    expect(s.total).toBe(171);
  });

  it('counts each controlled building and the historic bonus', () => {
    const s = scoreSeat('west', 'basic', snap({ buildings: { civ: 'rome', owned: null, controlled: ['egypt', 'rome'] } }));
    expect(s.buildingVP).toBe(4);
    expect(s.ownsBuilding).toBe(false);
    expect(s.controlsBuilding).toBe(true);
  });
});

describe('solo A.S.T. bonus', () => {
  it('gives 5 VP to the only nation in the Late Iron Age', () => {
    const rows = standings('west', 'basic', [seat('Rome', { astPosition: 16 }), seat('Egypt', { astPosition: 15 })], 9);
    expect(rows[0].nation).toBe('Rome');
    expect(rows[0].score.soloAstBonus).toBe(5);
    expect(rows[0].score.total).toBe(75 + 5);
    expect(rows[1].score.soloAstBonus).toBe(0);
  });

  it('gives no bonus when two nations reach it', () => {
    const rows = standings('west', 'basic', [seat('Rome', { astPosition: 16 }), seat('Egypt', { astPosition: 17 })], 9);
    expect(rows.every((r) => r.score.soloAstBonus === 0)).toBe(true);
  });

  it('gives no bonus when nobody reaches it', () => {
    const rows = standings('west', 'basic', [seat('Rome', { astPosition: 15 })], 9);
    expect(rows[0].score.soloAstBonus).toBe(0);
  });
});

describe('A.S.T. bonus with trade blocks', () => {
  const late = (...nations: string[]) => nations.map((n) => seat(n, { astPosition: 16 }));
  const winners = (block: 'mega' | 'west', players: number, ...nations: string[]) =>
    standings(block, 'basic', late(...nations), players)
      .filter((r) => r.score.soloAstBonus > 0)
      .map((r) => r.nation)
      .sort();

  it('goes to two players from different blocks with 12 or more players', () => {
    expect(winners('mega', 12, 'Rome', 'Persia')).toEqual(['Persia', 'Rome']);
    expect(winners('mega', 15, 'Rome')).toEqual(['Rome']);
  });

  it('goes to nobody for two in the same block, more than two, or fewer than 12 players', () => {
    expect(winners('mega', 12, 'Rome', 'Hatti')).toEqual([]);
    expect(winners('mega', 12, 'Rome', 'Hatti', 'Persia')).toEqual([]);
    expect(winners('mega', 10, 'Rome', 'Persia')).toEqual([]);
    expect(winners('mega', 12, 'Rome', 'Atlantis')).toEqual([]);
  });

  it('puts Assyria and Egypt in the East block at the player counts that move them', () => {
    expect([12, 13, 14, 15, 16, 17, 18].map((n) => tradeBlock('mega', n, 'Assyria'))).toEqual(['east', 'east', 'east', 'east', 'east', 'west', 'west']);
    expect([12, 13, 14, 15].map((n) => tradeBlock('mega', n, 'Egypt'))).toEqual(['west', 'east', 'east', 'west']);
    expect(tradeBlock('mega', 11, 'Rome')).toBeNull();
    expect(winners('mega', 12, 'Assyria', 'Rome')).toEqual(['Assyria', 'Rome']);
  });

  it('counts the seats at the table when there are more than the range starts at', () => {
    const others = ['Minoa', 'Celt', 'Carthage', 'Hatti', 'Iberia', 'Hellas', 'Egypt', 'Saba', 'Maurya', 'Babylon', 'Dravidia', 'Kushan', 'Persia', 'Nubia', 'Indus'];
    const rows = standings('mega', 'basic', [...late('Assyria', 'Rome'), ...others.map((n) => seat(n))], 15); // 17 seats
    expect(rows.every((r) => r.score.soloAstBonus === 0)).toBe(true);
  });
});

describe('standings', () => {
  it('ranks by score, with ties sharing a rank', () => {
    const rows = standings('west', 'basic', [seat('Rome', { cities: 2 }), seat('Egypt', { cities: 5 }), seat('Hatti', { cities: 2 })], 9);
    expect(rows.map((r) => [r.nation, r.rank])).toEqual([
      ['Egypt', 1],
      ['Hatti', 2],
      ['Rome', 2],
    ]);
  });
});

describe('A.S.T. era reached', () => {
  const adv = (list: string[]) => list.map((n) => we.find((a) => a.name === n)!);

  it('needs the cities as well as the Advances', () => {
    const three = adv(names(byPrice(0, 99), 3));
    expect(qualifiedAge('basic', 'we', three, 2).abbr).toBe('EBA');
    expect(qualifiedAge('basic', 'we', three, 3).abbr).toBe('MBA');
    expect(qualifiedAge('basic', 'we', [], 0).abbr).toBe('SA');
  });

  it('stops at the first age not met', () => {
    // Three Advances priced 200+ meet the later ages' Advance needs, but 2 cities stop at EBA.
    const big = adv(names(byPrice(200, 999), 3));
    expect(qualifiedAge('basic', 'we', big, 2).abbr).toBe('EBA');
    expect(qualifiedAge('basic', 'we', big, 5).abbr).toBe('LIA');
  });

  it('uses the expert table', () => {
    expect(qualifiedAge('expert', 'we', [], 2).abbr).toBe('SA');
    expect(qualifiedAge('expert', 'we', [], 3).abbr).toBe('EBA');
  });
});

describe('The Far East’s eras', () => {
  const fe = RULES.fe.advances;
  const cheap = fe.filter((a) => a.vp === 1);
  const temple = fe.find((a) => a.name === 'The Pinnacle Temple')!;

  it('reaches the last Expert age with all 15 of its Advances under 100', () => {
    expect(cheap).toHaveLength(15);
    const rest = fe.filter((a) => a.vp === 6 && a !== temple).slice(0, 7); // 15 + 42 = 57 VP
    expect(qualifiedAge('expert', 'fe', [...cheap, ...rest], 6).abbr).toBe('LIA');
    expect(qualifiedAge('expert', 'fe', [...cheap.slice(1), ...rest], 6).abbr).toBe('EIA');
  });

  it('counts The Pinnacle Temple as a city for requirements', () => {
    expect(qualifiedAge('basic', 'fe', [temple], 1).abbr).toBe('EBA');
    expect(qualifiedAge('basic', 'fe', [], 1).abbr).toBe('SA');
    const g = newGame('fareast', 6);
    const at = (astPosition: number, cities: number) => ({ ...g, owned: [temple.name], board: { ...g.board, astPosition, cities } });
    expect(astMove(at(5, 1), 'basic', 'Tang')).toMatchObject({ to: 6, moves: true });
    expect(astMove(at(5, 1), 'expert', 'Tang')).toMatchObject({ to: 5, next: { checks: [{ label: '3 cities', ok: false, have: 2, counting: temple.name }] } });
    // It is not a city on the map: with none there, the Expert marker still goes back.
    expect(astMove(at(7, 0), 'expert', 'Tang')).toMatchObject({ to: 6, noCities: true });
    // Nor is it scored as one.
    expect(scoreSeat('fareast', 'basic', snap({ owned: [temple.name], cities: 1 })).cities).toBe(1);
  });
});

describe('snapshots', () => {
  it('shares only owned Advances, cities, A.S.T. position and buildings', () => {
    let g = newGame('west', 9);
    g = reducer(g, { type: 'setBoard', board: { cities: 4, astPosition: 7 } });
    g = reducer(g, { type: 'setBuildings', buildings: { enabled: true, civ: 'rome' } });
    expect(snapshotOf(g)).toEqual({ owned: [], creditPicks: {}, cities: 4, astPosition: 7, buildings: { civ: 'rome', owned: null, controlled: [] }, census: null, ended: null, movedOn: null });
    expect(snapshotOf(newGame('fareast', 5)).buildings).toBeNull();
  });

  it('cleans what a phone sends', () => {
    const real = we[0].name;
    const s = cleanSnapshot('west', { owned: [real, real, 'Not an Advance', 3], cities: 99, astPosition: -4, buildings: { civ: 'atlantis', owned: 'rome', controlled: ['rome', 'nowhere'] } });
    expect(s).toEqual({ owned: [real], creditPicks: {}, cities: 9, astPosition: 1, buildings: { civ: null, owned: 'rome', controlled: ['rome'] }, census: null, ended: null, movedOn: null });
    expect(cleanSnapshot('fareast', { buildings: { owned: 'rome', controlled: ['tang'] } }).buildings).toEqual({ civ: null, owned: null, controlled: ['tang'] });
    expect(cleanSnapshot('west', null)).toEqual({ ...snap(), creditPicks: {}, census: null, ended: null, movedOn: null });
    // Credit picks are kept only for held cards, as non-zero whole numbers by colour.
    const picks = cleanSnapshot('west', { owned: ['Monument'], creditPicks: { Monument: { green: 20, red: 0, blue: 2.5, purple: 5 }, Pottery: { red: 5 } } });
    expect(picks.creditPicks).toEqual({ Monument: { green: 20 } });
  });
});

describe('A.S.T. alteration', () => {
  const at = (astPosition: number, cities: number) => {
    const g = newGame('west', 7);
    return { ...g, board: { ...g.board, astPosition, cities } };
  };

  it('uses the default track, or a nation’s own, under each A.S.T.', () => {
    expect(astTrack('basic', 'Rome')).toEqual({ starts: [1, 6, 9, 12, 15, 16], last: 16 });
    expect(astTrack('basic', 'saba')).toEqual({ starts: [1, 7, 10, 12, 15, 16], last: 16 });
    expect(astTrack('basic', 'Carthage')).toEqual({ starts: [1, 6, 10, 12, 15, 16], last: 16 });
    expect(astTrack('expert', 'Kushan')).toEqual({ starts: [1, 7, 9, 12, 15, 16], last: 17 });
    expect(astTrack('expert', 'Carthage')).toEqual(astTrack('expert', 'Rome'));
    // The Far East has no table yet.
    expect(astTrack('expert', 'Tang')).toEqual(astTrack('expert', null));
    expect(ageOfSpace('expert', 'we', astTrack('expert', 'Rome'), 17).abbr).toBe('LIA');
  });

  it('moves into the next space when its age’s requirements are met, and stays otherwise', () => {
    // Expert: space 6 is the Early Bronze Age (3 cities) for Rome, still the Stone Age for Minoa.
    expect(astMove(at(5, 2), 'expert', 'Rome')).toMatchObject({ from: 5, to: 5, moves: false, next: { space: 6 } });
    expect(astMove(at(5, 2), 'expert', 'Rome').next!.age.abbr).toBe('EBA');
    expect(astMove(at(5, 3), 'expert', 'Rome')).toMatchObject({ to: 6, moves: true });
    expect(astMove(at(5, 0), 'expert', 'Minoa')).toMatchObject({ to: 6, moves: true });
    // Basic: space 9 is still the Early Bronze Age for Celt (2 cities) but the Middle for Rome.
    expect(astMove(at(8, 2), 'basic', 'Celt')).toMatchObject({ to: 9, moves: true });
    expect(astMove(at(8, 2), 'basic', 'Rome')).toMatchObject({ to: 8, moves: false });
  });

  it('goes back one space under the Expert A.S.T. with no cities, once in an age that needs cities', () => {
    // Space 6 is Rome's first Early Bronze Age space (3 cities); for Minoa it is still the Stone Age.
    expect(astMove(at(7, 0), 'expert', 'Rome')).toEqual({ from: 7, to: 6, moves: false, noCities: true, next: null });
    expect(astMove(at(6, 0), 'expert', 'Rome')).toMatchObject({ to: 5, noCities: true });
    expect(astMove(at(6, 0), 'expert', 'Minoa')).toMatchObject({ to: 6, moves: false, noCities: false });
  });

  it('moves through the Stone Age with no cities, and stops before an age that needs them', () => {
    expect(astMove(at(1, 0), 'expert', 'Rome')).toMatchObject({ to: 2, moves: true, noCities: false });
    expect(astMove(at(4, 0), 'expert', 'Rome')).toMatchObject({ to: 5, moves: true });
    expect(astMove(at(5, 0), 'expert', 'Rome')).toMatchObject({ to: 5, moves: false, noCities: false });
    expect(astMove(at(4, 0), 'basic', 'Rome')).toMatchObject({ to: 5, moves: true, noCities: false });
  });

  it('stays at the end of the track', () => {
    expect(astMove(at(17, 9), 'expert', 'Rome')).toEqual({ from: 17, to: 17, moves: false, noCities: false, next: null });
    expect(astMove(at(16, 9), 'basic', 'Rome').next).toBeNull();
  });
});
