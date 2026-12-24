import { combinationFor, combinationSeats, createLiveClient } from '@torontomegaempires/megagames-client';
import { createMockLiveApi } from '@torontomegaempires/megagames-client/mock';
import { describe, expect, it } from 'vitest';
import type { BlockId } from '../data';
import { BLOCKS, buildingsIn, combinationsFor, commoditiesFor, commodityById, exactCounts, nationByName, nationsByAst, nationsIn, nationsOnSide, playerCountsFor, RULES, rulesFor, sameGame, seatGame, setValue, TOP_BLOCKS, tradeBlock } from '../data';
import { blockOfEdition, EDITION, playerCountOf, seatCap, seatUpdate, toTableView } from '../shared/megagames';
import { calamityEffect, calamityLimit } from './calamities';
import { newGame, playerCountLabel, reducer, startingCredits, tableCountLabel, type GameState } from './game';
import { combinedNote, fundsBreakdown } from './selectors';
import { movementOrder } from './sequence';
import { handLimit, reviewSpend, suggestSpend } from './spend';
import type { SeatSnapshot } from './standings';
import { standings } from './standings';

const snap = (over: Partial<SeatSnapshot> = {}): SeatSnapshot => ({ owned: [], cities: 0, astPosition: 1, buildings: null, ...over });
const EAST_FAR_EAST = ['Zhangzhung', 'Kushan', 'Maurya', 'Parthia', 'Indus', 'Dravidia', 'Tang', 'Song', 'Tibet', 'Đại Việt', 'Khmer', 'Srivijaya', 'Ming', 'Persia', 'Majapahit', 'Babylon', 'Mongol', 'Saba', 'Heian', 'Nubia'];
const ALL_21 = ['Hellas', 'Hatti', 'Minoa', 'Assyria', 'Egypt', 'Parthia', 'Babylon', 'Zhangzhung', 'Kushan', 'Maurya', 'Indus', 'Persia', 'Dravidia', 'Saba', 'Ming', 'Tang', 'Song', 'Tibet', 'Đại Việt', 'Khmer', 'Srivijaya'];
const WEST_EAST_12 = ['Rome', 'Hellas', 'Hatti', 'Minoa', 'Carthage', 'Egypt', 'Assyria', 'Parthia', 'Babylon', 'Persia', 'Saba', 'Nubia'];

/** The line-up the setup maps give for a game. */
function lineUp(block: BlockId, n: number): string[] {
  if (block === 'silk') return EAST_FAR_EAST.slice(0, n);
  if (block === 'mega') {
    if (n === 12) return WEST_EAST_12;
    const all = nationsIn('mega').map((x) => x.civ);
    const without: Record<number, string[]> = {
      13: ['Celt', 'Kushan', 'Indus', 'Maurya', 'Dravidia'],
      14: ['Kushan', 'Indus', 'Maurya', 'Dravidia'],
      15: ['Celt', 'Maurya', 'Dravidia'],
      16: ['Maurya', 'Dravidia'],
      17: ['Celt'],
      18: [],
      19: [],
      20: [],
    };
    return [...all.filter((x) => !without[n].includes(x)), ...['Zhangzhung', 'Tibet'].slice(0, Math.max(0, n - 18))];
  }
  const add = ['Majapahit', 'Nubia', null, 'Mongol', 'Nubia', 'Celt', 'Heian', 'Iberia', 'Sulawesi'];
  let seats = [...ALL_21];
  for (let k = 22; k <= n; k++) {
    if (k === 24) seats = [...seats.filter((x) => x !== 'Nubia'), 'Rome', 'Carthage'];
    else seats.push(add[k - 22]!);
  }
  return seats;
}

describe('Mega Empires with 10 to 30 players', () => {
  it('keeps four games on the start screen, with Mega Empires’ counts in groups', () => {
    expect(TOP_BLOCKS).toEqual(['west', 'east', 'fareast', 'mega']);
    expect(playerCountsFor('mega').map((p) => p.label)).toEqual(['10–11', '12', '13–14', '15–18', '19–20', '21–29', '30']);
    expect(playerCountsFor('east').at(-1)!.label).toBe('10–11');
    expect(combinationsFor(11)).toEqual(['mega']);
    expect(combinationsFor(12)).toEqual(['mega', 'silk']);
    expect(combinationsFor(20)).toEqual(['mega', 'silk']);
    expect(combinationsFor(21)).toEqual(['silk3']);
  });

  it('groups only counts that play alike on a phone', () => {
    const play = (block: BlockId, n: number) => ({
      credits: startingCredits(n),
      cards: commoditiesFor(block, n),
      hand: handLimit(newGame(block, n)),
      calamities: calamityLimit(newGame(block, n))?.text,
      buildings: buildingsIn(block, n),
      advances: nationsIn(block, n).map((x) => [x.civ, seatGame(block, n, x.civ)]),
    });
    for (const block of ['mega', 'silk', 'silk3'] as const) {
      for (const { value, max } of BLOCKS[block].playerCounts) {
        for (let n = value + 1; n <= max; n++) expect(play(block, n)).toEqual(play(block, value));
      }
    }
    expect(play('east', 11)).toEqual(play('east', 10));
  });

  it('asks for the exact count only to share a Mega Empires range, and reads it back', () => {
    expect(exactCounts('mega', 15)).toEqual([15, 16, 17, 18]);
    expect(exactCounts('silk3fe', 23)).toHaveLength(9);
    expect(exactCounts('silk', 12)).toEqual([]);
    expect(exactCounts('silk3', 30)).toEqual([]);
    expect(exactCounts('east', 10)).toEqual([]);
    for (const block of ['mega', 'silk', 'silk3'] as const) {
      for (const p of BLOCKS[block].playerCounts) {
        for (let n = p.value; n <= p.max; n++) {
          expect(seatCap(block, n)).toBe(n);
          expect(playerCountOf(block, n)).toBe(n);
          expect(playerCountLabel(block, n)).toBe(p.label);
          expect(tableCountLabel(block, n)).toBe(String(n));
        }
      }
    }
    expect(seatCap('east', 10)).toBe(11);
    expect(playerCountOf('east', 11)).toBe(10);
  });

  it('offers only what Mega Games accepts: combinations, counts and nations', () => {
    for (const block of ['mega', 'silk', 'silk3'] as const) {
      const { combination } = BLOCKS[block];
      for (const { value } of BLOCKS[block].playerCounts) {
        expect(combinationFor(EDITION[block], combination, seatCap(block, value))).toMatchObject({ value: { slug: combination } });
        const nations = nationsIn(block, value);
        expect(nations.length).toBeGreaterThanOrEqual(value);
        for (const n of nations) expect(combinationSeats(combination!, n.civ)).toBe(true);
        // Every nation is on one side or the other.
        const { sides } = BLOCKS[block];
        if (sides) expect(nationsOnSide(sides.we, value).length + nationsOnSide(sides.fe, value).length).toBe(nations.length);
      }
      expect(blockOfEdition('mega-empires', combination)).toBe(block);
    }
  });

  it('splits the line-ups on the setup maps into even blocks', () => {
    for (const block of ['mega', 'silk', 'silk3'] as const) {
      const ranges = BLOCKS[block].playerCounts.filter((p) => p.value >= 12);
      for (let n = ranges[0].value; n <= ranges.at(-1)!.max; n++) {
        const seats = lineUp(block, n);
        expect(new Set(seats).size).toBe(n);
        const offered = nationsIn(block, n).map((x) => x.civ);
        const sizes: Record<string, number> = {};
        for (const nation of seats) {
          expect(offered).toContain(nation);
          const at = tradeBlock(block, n, nation)!;
          sizes[at] = (sizes[at] ?? 0) + 1;
        }
        const counts = Object.values(sizes);
        expect(counts, `${block} ${n}`).toHaveLength(block === 'silk3' ? 3 : 2);
        expect(Math.max(...counts) - Math.min(...counts), `${block} ${n}`).toBeLessThanOrEqual(1);
      }
    }
  });

  it('gives each nation its own block’s Advances', () => {
    expect(seatGame('silk', 15, 'Persia')).toBe('silk');
    expect(seatGame('silk', 15, 'Tibet')).toBe('silkfe');
    expect(seatGame('silkfe', 15, 'Zhangzhung')).toBe('silk');
    expect(seatGame('silk3', 29, 'Tibet')).toBe('silk3fe');
    expect(seatGame('silk3', 30, 'Tibet')).toBe('silk3'); // in the East block
    expect(seatGame('mega', 20, 'Tibet')).toBe('mega');
    expect(seatGame('silkfe', 15, '')).toBe('silkfe');
    expect(rulesFor('silkfe').advances).toBe(RULES.fe.advances);
    expect(rulesFor('silk3').advances).toBe(RULES.we.advances);
    expect(sameGame('silk', 'silkfe')).toBe(false);
    expect(sameGame('silk', 'mega')).toBe(false);
  });

  it('adds Zhangzhung and Tibet, and their buildings, only where they play', () => {
    const civs = (list: { civ: string }[]) => list.map((x) => x.civ);
    expect(nationsIn('east', 9)).toHaveLength(9);
    expect(civs(nationsIn('east', 11))).toEqual(expect.arrayContaining(['Zhangzhung', 'Tibet']));
    expect(buildingsIn('east', 9)).toHaveLength(9);
    expect(buildingsIn('east', 11)).toHaveLength(20);
    expect(nationsIn('mega', 18)).toHaveLength(18);
    expect(nationsIn('mega', 20)).toHaveLength(20);
    expect(buildingsIn('silk', 12)).toHaveLength(30);
    // The Far East's nations share A.S.T. numbers with the others, and go after them.
    expect(civs(nationsByAst(nationsIn('silk3', 30))).slice(0, 6)).toEqual(['Minoa', 'Mongol', 'Saba', 'Assyria', 'Majapahit', 'Maurya']);
    const tied = ['Majapahit', 'Assyria'].map((nation) => ({ id: nation, nation, census: 20, movesLast: false }));
    expect(movementOrder(tied).order.map((x) => x.nation)).toEqual(['Assyria', 'Majapahit']);
  });
});

describe('The Silk Road’s rules', () => {
  const total = (block: BlockId, n: number) => commoditiesFor(block, n).reduce((t, x) => t + (x.copies ?? x.max), 0);
  const hand = (g: GameState, counts: Record<string, number>) => Object.entries(counts).reduce((s, [id, count]) => reducer(s, { type: 'setCommodity', id, count }), g);

  it('uses its own trade cards', () => {
    expect(commoditiesFor('silk', 14)).toHaveLength(36);
    expect(commoditiesFor('silkfe', 15)).toHaveLength(45);
    expect(commoditiesFor('silk3', 21)).toHaveLength(54);
    // The rulebook's overview: 578 cards, with 11 calamities in each of 8 stacks and 40 Water.
    expect(total('silk3', 30) + 8 * 11 + 40).toBe(578);
    expect(commoditiesFor('silk3fe', 30).find((x) => x.id === 'fe-oil')).toMatchObject({ max: 8, copies: 12 });
    expect(commoditiesFor('silk3', 30).find((x) => x.id === 'fe-fish')!.copies).toBeUndefined();
    for (const x of commoditiesFor('silk3', 30)) expect(commodityById(x.id)).toBeDefined();
  });

  it('counts cards beyond a full set as a second set', () => {
    const oil = commodityById('fe-oil')!;
    expect(setValue(oil, 8)).toBe(4 * 64);
    expect(setValue(oil, 12)).toBe(4 * 64 + 4 * 16);
    const g = hand(newGame('silk3', 25), { 'fe-oil': 12 });
    expect(fundsBreakdown(g).cards).toBe(4 * 64 + 4 * 16);
  });

  it('suggests a full set and leaves the extra copies in hand', () => {
    const start = newGame('silk3', 25);
    const cheap = rulesFor('silk3').advances.find((a) => a.price >= 200 && a.price <= 256)!;
    const g = { ...hand(start, { 'fe-oil': 12 }), considering: [cheap.name] };
    const spend = suggestSpend(g);
    expect(spend.cards).toEqual({ 'fe-oil': 8 });
    expect(reviewSpend(g, spend)).toMatchObject({ ok: true, left: 4 });
  });

  it('allows 10 cards in hand from 21 players', () => {
    expect([11, 12, 20, 21, 30].map((n) => handLimit(newGame(n < 21 ? 'mega' : 'silk3', n)))).toEqual([8, 9, 9, 10, 10]);
    expect([12, 13, 20, 21, 30].map(startingCredits)).toEqual([5, 0, 0, 0, 0]);
  });

  it('gives the A.S.T. bonus to up to one player from each block', () => {
    const winners = (block: BlockId, n: number, ...late: string[]) =>
      standings(block, 'basic', late.map((nation) => ({ id: nation, name: nation, nation, snapshot: snap({ astPosition: 16 }) })), n)
        .filter((r) => r.score.soloAstBonus > 0).length;
    expect(winners('silk3', 25, 'Rome', 'Persia', 'Tang')).toBe(3);
    expect(winners('silk3', 25, 'Rome', 'Tang')).toBe(2);
    expect(winners('silk3', 25, 'Rome', 'Celt', 'Tang')).toBe(0);
    expect(winners('silk', 15, 'Persia', 'Tang')).toBe(2);
    expect(winners('silk', 15, 'Song', 'Tang')).toBe(0);
    expect(winners('east', 11, 'Persia', 'Tibet')).toBe(0);
  });

  it('lists the other block’s calamities that can be traded across, without Advance effects', () => {
    const names = rulesFor('silk').calamities.map((c) => c.name);
    expect(names).toEqual(expect.arrayContaining(['Piracy', 'Pirate Invasion', 'Anarchy', 'Slave Revolt', 'Rebellion']));
    expect(names).not.toContain('Typhoon'); // non-tradeable, so it stays in The Far East's block
    expect(new Set(names).size).toBe(names.length);
    const other = rulesFor('silk').calamities.find((c) => c.name === 'Rebellion')!;
    expect(other).toMatchObject({ otherBlock: true, advances: [] });
    expect(calamityEffect(newGame('silk', 15), other)).toEqual({ values: [], notes: [] });
    // Its effect is the one in its own block's rules, and none of this side's Advances name it.
    for (const [side, own, from] of [['silk', 'we', 'fe'], ['silkfe', 'fe', 'we']] as const) {
      for (const c of rulesFor(side).calamities.filter((x) => x.otherBlock)) {
        expect(c.description).toBe(RULES[from].calamities.find((x) => x.name === c.name)!.description);
        expect(RULES[own].advances.some((a) => a.calamities.some((i) => i.calamity === c.name))).toBe(false);
      }
    }
    expect(RULES.we.calamities.some((c) => c.otherBlock)).toBe(false);
  });

  it('says how many calamities a player keeps', () => {
    const pick = (block: BlockId, n: number, ...names: string[]) => calamityLimit(names.reduce((g, name) => reducer(g, { type: 'toggleCalamity', name }), newGame(block, n)));
    expect(pick('west', 9)).toBeNull();
    expect(pick('silk', 13, 'Famine', 'Piracy', 'Flood')!.over).toBe(true);
    expect(pick('silk', 15, 'Famine', 'Piracy', 'Flood')!.over).toBe(false);
    expect(pick('silk', 15, 'Epidemic', 'Piracy', 'Rebellion')!.over).toBe(true); // three tradeable
    expect(pick('mega', 15, 'Famine', 'Piracy', 'Flood')!.over).toBe(true);
    expect(pick('mega', 15, 'Famine', 'Piracy', 'Banditry')!.over).toBe(false);
    expect(pick('mega', 20)).toEqual(pick('mega', 18)); // The Silk Road notes only changes, and has none here
  });

  it('names real Advances in its notes', () => {
    const noted = (block: BlockId) => rulesFor(block).advances.filter((a) => combinedNote(newGame(block, 25), a.name)).map((a) => a.name);
    expect([...noted('silk3'), ...noted('silk3fe')]).toHaveLength(9);
    expect(combinedNote(newGame('mega', 15), 'Diplomacy')).toBeNull();
  });
});

describe('sharing a Silk Road game', () => {
  it('scores each seat by its own Advances, and sends both kinds to Mega Games', async () => {
    const mock = createMockLiveApi();
    const api = createLiveClient({ baseUrl: 'http://mock.test', fetch: mock.fetch });
    const n = 25;
    const update = (nation: string, owned: string[]) => seatUpdate({ block: seatGame('silk3', n, nation), astMode: 'basic', playerCount: n }, snap({ owned }), 0);
    const west = RULES.we.advances.slice(0, 2).map((a) => a.name);
    const far = RULES.fe.advances.slice(0, 3).map((a) => a.name);
    const made = await api.createGame({ edition: EDITION.silk3, combination: BLOCKS.silk3.combination, playerCount: seatCap('silk3', n), seat: { name: 'Ann', nation: 'Tang', ...update('Tang', far) } });
    const joined = await api.joinGame(made.game.code, { name: 'Bo', nation: 'Rome', ...update('Rome', west) });
    const v = toTableView(joined.game)!;
    expect(v).toMatchObject({ block: 'silk3', playerCount: n });
    const vp = (rules: 'we' | 'fe', names: string[]) => names.reduce((t, x) => t + RULES[rules].byName.get(x)!.vp, 0);
    expect(v.standings.find((r) => r.nation === 'Tang')!.score.advanceVP).toBe(vp('fe', far));
    expect(v.standings.find((r) => r.nation === 'Rome')!.score.advanceVP).toBe(vp('we', west));
    expect(joined.game.seats.map((s) => s.advances.length).sort()).toEqual([2, 3]);
  });

  it('spells every nation as Mega Games does', async () => {
    const mock = createMockLiveApi();
    const api = createLiveClient({ baseUrl: 'http://mock.test', fetch: mock.fetch });
    const all = nationsIn('silk3', 30);
    const made = await api.createGame({ edition: EDITION.silk3, combination: 'west-east-far-east', playerCount: 30, seat: { name: 'Ann', nation: all[0].civ } });
    let game = made.game;
    for (const x of all.slice(1)) game = (await api.joinGame(made.game.code, { name: x.civ, nation: x.civ })).game;
    expect(game.seats).toHaveLength(30);
    for (const s of game.seats) {
      expect(nationByName(s.nation)).toBeDefined();
      expect(s.block).toBe(tradeBlock('silk3', 30, s.nation));
    }
  });
});
