import { describe, expect, it } from 'vitest';
import type { BlockId } from '../data';
import { rulesFor } from '../data';
import type { GameState } from './game';
import { boatCost, loadTurns, newGame, reducer } from './game';
import { cityCost, citySupport } from './selectors';
import { expansionDefault, MOVE_LAST_ADVANCES, movementOrder, movesLast, taxDue, taxRates, turnStep } from './sequence';

const game = (block: BlockId, { cities = 4, tokens = 30, treasury = 0, boats = 0, owned = [] as string[] } = {}): GameState => {
  const g = newGame(block, 5);
  return { ...g, owned, board: { ...g.board, cities, tokens, boats }, funding: { ...g.funding, treasury } };
};

describe('tax collection', () => {
  it('names only Advances that exist in each edition', () => {
    for (const name of ['Coinage', 'Monarchy', 'Democracy']) expect(rulesFor('west').byName.has(name), name).toBe(true);
    for (const name of ['Administrative System', 'School of Principle', 'Advanced Tax System']) expect(rulesFor('fareast').byName.has(name), name).toBe(true);
  });

  it('offers rate 2, with 1 and 3 from Coinage and 3 from Monarchy or Administrative System', () => {
    expect(taxRates(game('west'))).toEqual([2]);
    expect(taxRates(game('west', { owned: ['Coinage'] }))).toEqual([1, 2, 3]);
    expect(taxRates(game('west', { owned: ['Monarchy'] }))).toEqual([2, 3]);
    expect(taxRates(game('fareast'))).toEqual([2]);
    expect(taxRates(game('fareast', { owned: ['Administrative System'] }))).toEqual([2, 3]);
  });

  it('taxes every city from stock', () => {
    expect(taxDue(game('west'), 2)).toMatchObject({ taxedCities: 4, due: 8, collected: 8, short: 0, protectedBy: null, exemptBy: null });
  });

  it('exempts 2 cities with School of Principle in The Far East', () => {
    expect(taxDue(game('fareast', { owned: ['School of Principle'] }), 2)).toMatchObject({ taxedCities: 2, due: 4, exemptBy: 'School of Principle' });
    expect(taxDue(game('fareast', { cities: 1, owned: ['School of Principle'] }), 2)).toMatchObject({ taxedCities: 0, due: 0 });
  });

  it('reports a shortfall when stock runs out, and the Advance that stops a revolt', () => {
    // 55 − 30 on the map − 20 in treasury leaves 5 in stock.
    expect(taxDue(game('west', { treasury: 20 }), 2)).toMatchObject({ due: 8, collected: 5, short: 3, protectedBy: null });
    expect(taxDue(game('west', { treasury: 20, owned: ['Democracy'] }), 2)).toMatchObject({ short: 3, protectedBy: 'Democracy' });
    expect(taxDue(game('fareast', { treasury: 20, owned: ['Advanced Tax System'] }), 2).protectedBy).toBe('Advanced Tax System');
  });

  it('collects into treasury once a turn, and can be undone', () => {
    let g = reducer(game('west', { treasury: 3 }), { type: 'collectTax', amount: 8 });
    expect(g.funding.treasury).toBe(11);
    expect(g.taxed).toEqual({ turn: 1, amount: 8 });
    // Collecting again replaces the first collection rather than adding to it.
    g = reducer(g, { type: 'collectTax', amount: 6 });
    expect(g.funding.treasury).toBe(9);
    g = reducer(g, { type: 'undoTax' });
    expect(g.funding.treasury).toBe(3);
    expect(g.taxed).toBeNull();
  });

  it('takes no more than stock holds', () => {
    const g = reducer(game('west', { treasury: 20 }), { type: 'collectTax', amount: 8 });
    expect(g.funding.treasury).toBe(25);
    expect(g.taxed!.amount).toBe(5);
  });

  it('is offered again on the next turn, and undo leaves an earlier turn alone', () => {
    let g = reducer(game('west'), { type: 'collectTax', amount: 8 });
    g = reducer(g, { type: 'endTurn', astPosition: 2, score: 0, at: '2026-12-11T20:00:00Z' });
    expect(g.taxed?.turn).toBe(1);
    expect(reducer(g, { type: 'undoTax' })).toBe(g);
  });

  it('counts as checking treasury this turn even when nothing is collected', () => {
    let g = reducer(game('west', { cities: 0 }), { type: 'endTurn', astPosition: 2, score: 0, at: '2026-12-11T20:00:00Z' });
    g = reducer(g, { type: 'collectTax', amount: 0 });
    expect(g.setOn.treasury).toBe(2);
  });
});

describe('census', () => {
  it('is the population on the map after expansion, and counts it as checked', () => {
    let g = reducer(game('west', { tokens: 12, treasury: 5 }), { type: 'endTurn', astPosition: 2, score: 0, at: '2026-12-11T20:00:00Z' });
    g = reducer(g, { type: 'expand', added: 12 });
    expect(g.census).toEqual({ turn: 2, count: 24 });
    expect(g.setOn.tokens).toBe(2);
    g = reducer(g, { type: 'expand', added: 0 });
    expect(g.census).toEqual({ turn: 2, count: 12 });
    expect(reducer(g, { type: 'undoExpand' }).census).toBeNull();
  });

  it('forgets tax and census from turns after a corrected turn', () => {
    let g = reducer(game('west'), { type: 'setTurn', turn: 5 });
    g = reducer(reducer(g, { type: 'expand', added: 0 }), { type: 'collectTax', amount: 8 });
    g = reducer(g, { type: 'setTurn', turn: 4 });
    expect(g.census).toBeNull();
    expect(g.taxed).toBeNull();
  });

  it('loads older saves with neither, and drops records later than the saved turn', () => {
    expect(loadTurns({})).toMatchObject({ taxed: null, census: null });
    expect(loadTurns({ turn: 3, taxed: { turn: 3, amount: 8 }, census: { turn: 9, count: 30 } })).toMatchObject({
      taxed: { turn: 3, amount: 8 },
      census: null,
    });
  });
});

describe('population expansion', () => {
  const start = (tokens: number, treasury = 0) => {
    let g = newGame('west', 7);
    g = reducer(g, { type: 'setBoard', board: { tokens } });
    return reducer(g, { type: 'setTreasury', treasury });
  };

  it('starts a game with 1 token on the map and doubles it', () => {
    const g = newGame('west', 7);
    expect(g.board.tokens).toBe(1);
    expect(expansionDefault(g)).toBe(1);
  });

  it('suggests what stock has left after tax when it can’t double', () => {
    // 30 on the map, 15 in treasury: 10 left in stock.
    expect(expansionDefault(start(30, 15))).toBe(10);
    expect(expansionDefault(start(12, 5))).toBe(12);
  });

  it('adds from stock, replaces a second expansion and undoes it', () => {
    let g = reducer(start(12, 5), { type: 'expand', added: 12 });
    expect(g.board.tokens).toBe(24);
    expect(g.expanded).toEqual({ turn: 1, added: 12 });
    expect(expansionDefault(g)).toBe(12);
    g = reducer(g, { type: 'expand', added: 8 });
    expect(g.board.tokens).toBe(20);
    g = reducer(g, { type: 'undoExpand' });
    expect(g.board.tokens).toBe(12);
    expect(g.expanded).toBeNull();
  });

  it('never takes more than stock holds', () => {
    const g = reducer(start(30, 15), { type: 'expand', added: 30 });
    expect(g.board.tokens).toBe(40);
  });

  it('forgets an expansion from a later turn when the turn is corrected back, and loads a saved one', () => {
    let g = reducer(start(4), { type: 'setTurn', turn: 3 });
    g = reducer(g, { type: 'expand', added: 4 });
    expect(reducer(g, { type: 'setTurn', turn: 2 }).expanded).toBeNull();
    expect(loadTurns({ turn: 3, expanded: { turn: 3, added: 4 } }).expanded).toEqual({ turn: 3, added: 4 });
    expect(loadTurns({ turn: 2, expanded: { turn: 3, added: 4 } }).expanded).toBeNull();
  });
});

describe('boats', () => {
  it('starts at 0 and stays within 0 to 4', () => {
    const g = newGame('west', 7);
    expect(g.board.boats).toBe(0);
    expect(reducer(g, { type: 'setBoard', board: { boats: 9 } }).board.boats).toBe(4);
    expect(reducer(g, { type: 'setBoard', board: { boats: -1 } }).board.boats).toBe(0);
  });

  it('costs 2 tokens: both from population, one of each, or both from treasury', () => {
    expect(boatCost('pop')).toEqual({ map: 2, treasury: 0 });
    expect(boatCost('split')).toEqual({ map: 1, treasury: 1 });
    expect(boatCost('treasury')).toEqual({ map: 0, treasury: 2 });
    const start = game('west', { tokens: 20, treasury: 6 });
    let g = reducer(start, { type: 'buildBoat', pay: 'pop' });
    expect(g.board).toMatchObject({ boats: 1, tokens: 18 });
    g = reducer(g, { type: 'buildBoat', pay: 'split' });
    expect(g.board).toMatchObject({ boats: 2, tokens: 17 });
    g = reducer(g, { type: 'buildBoat', pay: 'treasury' });
    expect(g.board.boats).toBe(3);
    expect(g.funding.treasury).toBe(3);
    expect(g.boatBuild).toEqual({ turn: 1, paid: ['pop', 'split', 'treasury'] });
  });

  it('refuses what the map or treasury can’t pay, and a fifth boat', () => {
    const poor = game('west', { tokens: 1, treasury: 1 });
    expect(reducer(poor, { type: 'buildBoat', pay: 'pop' })).toBe(poor);
    expect(reducer(poor, { type: 'buildBoat', pay: 'treasury' })).toBe(poor);
    expect(reducer(poor, { type: 'buildBoat', pay: 'split' }).board.boats).toBe(1);
    const full = game('west', { tokens: 20, boats: 4 });
    expect(reducer(full, { type: 'buildBoat', pay: 'pop' })).toBe(full);
  });

  it('undoes one built boat and gives back what it cost', () => {
    let g = game('west', { tokens: 20, treasury: 4 });
    g = reducer(reducer(g, { type: 'buildBoat', pay: 'pop' }), { type: 'buildBoat', pay: 'treasury' });
    g = reducer(g, { type: 'undoBoatBuild', index: 0 });
    expect(g.board).toMatchObject({ boats: 1, tokens: 20 });
    expect(g.funding.treasury).toBe(2);
    expect(g.boatBuild?.paid).toEqual(['treasury']);
    g = reducer(g, { type: 'undoBoatBuild', index: 0 });
    expect(g.boatBuild).toBeNull();
    expect(g.funding.treasury).toBe(4);
  });

  it('builds only 4 in a turn, even after destroying some', () => {
    let g = game('west', { tokens: 40, boats: 4 });
    for (let i = 0; i < 4; i++) g = reducer(g, { type: 'maintainBoat', index: i, how: 'destroy' });
    expect(g.board.boats).toBe(0);
    for (let i = 0; i < 4; i++) g = reducer(g, { type: 'buildBoat', pay: 'pop' });
    expect(g.board.boats).toBe(4);
    for (let i = 0; i < 4; i++) g = reducer(g, { type: 'maintainBoat', index: 0, how: 'destroy' });
    const again = reducer(g, { type: 'buildBoat', pay: 'pop' });
    expect(again.boatBuild?.paid.length).toBe(4);
  });

  it('charges 1 population or 1 treasury for each boat from earlier turns, or destroys it', () => {
    const start = game('west', { tokens: 20, treasury: 3, boats: 3 });
    let g = reducer(start, { type: 'maintainBoat', index: 0, how: 'pop' });
    g = reducer(g, { type: 'maintainBoat', index: 1, how: 'treasury' });
    g = reducer(g, { type: 'maintainBoat', index: 2, how: 'destroy' });
    expect(g.board).toMatchObject({ boats: 2, tokens: 19 });
    expect(g.funding.treasury).toBe(2);
    expect(g.boatUpkeep).toEqual({ turn: 1, carried: 3, paid: ['pop', 'treasury', 'destroy'] });
    expect(reducer(g, { type: 'maintainBoat', index: 0, how: 'pop' })).toBe(g);
    g = reducer(g, { type: 'undoBoatMaintain', index: 2 });
    expect(g.board.boats).toBe(3);
    g = reducer(reducer(g, { type: 'undoBoatMaintain', index: 0 }), { type: 'undoBoatMaintain', index: 1 });
    expect(g.board).toMatchObject({ boats: 3, tokens: 20 });
    expect(g.funding.treasury).toBe(3);
    expect(g.boatUpkeep).toBeNull();
  });

  it('doesn’t charge upkeep on boats built this turn', () => {
    let g = reducer(game('west', { tokens: 20, boats: 1 }), { type: 'buildBoat', pay: 'pop' });
    g = reducer(g, { type: 'maintainBoat', index: 0, how: 'pop' });
    expect(g.boatUpkeep?.carried).toBe(1);
    expect(reducer(g, { type: 'maintainBoat', index: 1, how: 'pop' })).toBe(g);
    expect(g.board).toMatchObject({ boats: 2, tokens: 17 });
  });

  it('refuses upkeep the map or treasury can’t pay', () => {
    const g = game('west', { tokens: 0, treasury: 0, boats: 1 });
    expect(reducer(g, { type: 'maintainBoat', index: 0, how: 'pop' })).toBe(g);
    expect(reducer(g, { type: 'maintainBoat', index: 0, how: 'treasury' })).toBe(g);
    expect(reducer(g, { type: 'maintainBoat', index: 0, how: 'destroy' }).board.boats).toBe(0);
  });

  it('forgets a later turn’s boats when the turn is corrected, and loads saved ones', () => {
    let g = reducer(game('west', { tokens: 20, boats: 1 }), { type: 'setTurn', turn: 3 });
    g = reducer(reducer(g, { type: 'buildBoat', pay: 'pop' }), { type: 'maintainBoat', index: 0, how: 'pop' });
    const back = reducer(g, { type: 'setTurn', turn: 2 });
    expect(back.boatBuild).toBeNull();
    expect(back.boatUpkeep).toBeNull();
    expect(loadTurns({ turn: 3, boatBuild: g.boatBuild, boatUpkeep: g.boatUpkeep })).toMatchObject({ boatBuild: g.boatBuild, boatUpkeep: g.boatUpkeep });
    // A save from before boats had a row each loads without them.
    expect(loadTurns({ turn: 3, boatBuild: { turn: 3, count: 2, map: 4, treasury: 0 } }).boatBuild).toBeNull();
  });
});

describe('phase checkpoints', () => {
  it('records the board and a score worked out from it, one for each turn and phase', () => {
    let g = reducer(game('west', { cities: 2, tokens: 30, treasury: 4 }), { type: 'collectTax', amount: 4 });
    g = reducer(g, { type: 'recordPhase', phase: 'tax', at: '2026-12-11T20:00:00Z', score: (s) => s.funding.treasury });
    expect(g.turns).toEqual([{ turn: 1, phase: 'tax', cities: 2, population: 30, treasury: 8, astPos: 1, score: 8, at: '2026-12-11T20:00:00Z' }]);
    g = reducer(g, { type: 'buildCities', sites: 1, wilderness: 0, fromTreasury: 0 });
    g = reducer(g, { type: 'recordPhase', phase: 'cities', at: '2026-12-11T20:05:00Z', score: (s) => s.board.cities });
    g = reducer(g, { type: 'recordPhase', phase: 'cities', at: '2026-12-11T20:06:00Z', score: (s) => s.board.cities + 10 });
    expect(g.turns.map((c) => [c.phase, c.cities, c.population, c.score])).toEqual([
      ['tax', 2, 30, 8],
      ['cities', 3, 24, 13],
    ]);
  });
});

describe('city construction', () => {
  it('costs 6 on a city site and 12 in the wilderness, one more each with Paddy Field Farming', () => {
    expect(cityCost(game('west'), 2, 1)).toMatchObject({ perSite: 6, perWilderness: 12, total: 24, maxFromTreasury: 0, treasuryBy: [] });
    expect(cityCost(game('fareast', { owned: ['Paddy Field Farming'] }), 1, 1)).toMatchObject({ perSite: 7, perWilderness: 13, total: 20 });
  });

  it('lets treasury pay half of one city with Architecture, and 1 a city with Temple Construction or Standardization', () => {
    expect(cityCost(game('west', { owned: ['Architecture'] }), 2, 0).maxFromTreasury).toBe(3);
    expect(cityCost(game('west', { owned: ['Architecture'] }), 1, 1).maxFromTreasury).toBe(6);
    expect(cityCost(game('west', { owned: ['Architecture'] }), 0, 0).maxFromTreasury).toBe(0);
    const fe = cityCost(game('fareast', { owned: ['Temple Construction', 'Standardization'] }), 3, 0);
    expect(fe).toMatchObject({ maxFromTreasury: 6, treasuryBy: ['Temple Construction', 'Standardization'] });
  });

  it('adds cities and sends their tokens from the map and treasury back to stock', () => {
    const g = reducer(game('west', { cities: 2, tokens: 30, treasury: 5, owned: ['Architecture'] }), { type: 'buildCities', sites: 2, wilderness: 1, fromTreasury: 3 });
    expect(g.board).toMatchObject({ cities: 5, tokens: 9 });
    expect(g.funding.treasury).toBe(2);
    expect(g.built).toEqual({ turn: 1, sites: 2, wilderness: 1, tokens: 21, treasury: 3 });
  });

  it('pays no more from treasury than allowed or held', () => {
    const g = reducer(game('west', { cities: 0, tokens: 30, treasury: 1, owned: ['Architecture'] }), { type: 'buildCities', sites: 1, wilderness: 0, fromTreasury: 9 });
    expect(g.funding.treasury).toBe(0);
    expect(g.board.tokens).toBe(25);
  });

  it('refuses a build the map can’t pay for or that passes 9 cities', () => {
    const short = game('west', { cities: 0, tokens: 10 });
    expect(reducer(short, { type: 'buildCities', sites: 0, wilderness: 1, fromTreasury: 0 })).toBe(short);
    const full = game('west', { cities: 8, tokens: 40 });
    expect(reducer(full, { type: 'buildCities', sites: 2, wilderness: 0, fromTreasury: 0 })).toBe(full);
  });

  it('replaces a second build this turn, undoes it, and forgets a later turn’s build when the turn is corrected', () => {
    let g = game('west', { cities: 1, tokens: 30, treasury: 4 });
    g = reducer(g, { type: 'buildCities', sites: 2, wilderness: 0, fromTreasury: 0 });
    g = reducer(g, { type: 'buildCities', sites: 1, wilderness: 0, fromTreasury: 0 });
    expect(g.board).toMatchObject({ cities: 2, tokens: 24 });
    g = reducer(g, { type: 'undoBuild' });
    expect(g.board).toMatchObject({ cities: 1, tokens: 30 });
    expect(g.built).toBeNull();
    let later = reducer(game('west', { cities: 1, tokens: 30 }), { type: 'setTurn', turn: 3 });
    later = reducer(later, { type: 'buildCities', sites: 1, wilderness: 0, fromTreasury: 0 });
    expect(reducer(later, { type: 'setTurn', turn: 2 }).built).toBeNull();
    expect(loadTurns({ turn: 3, built: later.built }).built).toEqual(later.built);
  });
});

describe('city support', () => {
  it('needs 2 tokens a city, 3 with Cultural Ascendancy, and none for 2 cities with School of Principle', () => {
    expect(citySupport(game('west', { cities: 4, tokens: 5 }))).toEqual({ rate: 2, free: 0, needed: 8, short: 3 });
    expect(citySupport(game('west', { cities: 2, tokens: 6, owned: ['Cultural Ascendancy'] }))).toMatchObject({ rate: 3, short: 0 });
    expect(citySupport(game('fareast', { cities: 3, tokens: 1, owned: ['School of Principle'] }))).toMatchObject({ free: 2, needed: 2, short: 1 });
  });

  it('turns a city into tokens from stock until the rest are supported, and undoes it', () => {
    let g = game('west', { cities: 4, tokens: 4 });
    g = reducer(g, { type: 'reduceCity', tokens: 1 });
    expect(g.board).toMatchObject({ cities: 3, tokens: 5 });
    g = reducer(g, { type: 'reduceCity', tokens: 2 });
    expect(g.board).toMatchObject({ cities: 2, tokens: 7 });
    expect(g.reduced).toEqual({ turn: 1, cities: 2, tokens: 3 });
    expect(reducer(g, { type: 'reduceCity', tokens: 2 })).toBe(g);
    const back = reducer(g, { type: 'undoReduce' });
    expect(back.board).toMatchObject({ cities: 4, tokens: 4 });
    expect(back.reduced).toBeNull();
    expect(loadTurns({ turn: 1, reduced: g.reduced }).reduced).toEqual(g.reduced);
  });

  it('places no more than the stock holds', () => {
    const g = reducer(game('west', { cities: 2, tokens: 1, treasury: 53 }), { type: 'reduceCity', tokens: 5 });
    expect(g.board).toMatchObject({ cities: 1, tokens: 2 });
  });
});

describe('movement order', () => {
  const seat = (nation: string, census: number | null, movesLast = false) => ({ id: nation, nation, census, movesLast });

  it('moves the largest census first, ties to the nation earlier on the A.S.T.', () => {
    // Minoa is 1st on the A.S.T., Egypt 17th.
    const { order, uncounted } = movementOrder([seat('Hellas', 5), seat('Egypt', 12), seat('Rome', 31), seat('Minoa', 12), seat('Babylon', null)]);
    expect(order.map((s) => s.nation)).toEqual(['Rome', 'Minoa', 'Egypt', 'Hellas']);
    expect(uncounted.map((s) => s.nation)).toEqual(['Babylon']);
  });

  it('moves holders of Military or Military Strategy after everyone without, whatever their census', () => {
    const { order } = movementOrder([seat('Rome', 40), seat('Minoa', 5, true), seat('Egypt', 3, true), seat('Hellas', 20)]);
    expect(order.map((s) => s.nation)).toEqual(['Rome', 'Hellas', 'Minoa', 'Egypt']);
  });

  it('knows Military in The West and Military Strategy in The Far East', () => {
    expect(rulesFor('west').byName.has('Military')).toBe(true);
    expect(rulesFor('fareast').byName.has('Military Strategy')).toBe(true);
    expect(MOVE_LAST_ADVANCES).toEqual(['Military', 'Military Strategy']);
    expect(movesLast(['Military Strategy'])).toBe(true);
    expect(movesLast(['Diplomacy'])).toBe(false);
  });
});

describe('the table’s turn', () => {
  const row = (seat: number, turn: number | null, ended: number | null = null, movedOn: number | null = null) => ({ seat, turn, ended, movedOn });

  it('waits until every seat has ended the turn, this one included', () => {
    const rows = [row(1, 4, 4), row(2, 4), row(3, 4, 4)];
    expect(turnStep(rows, 1, 4, true)).toEqual({ kind: 'wait', waiting: [rows[1]] });
    expect(turnStep(rows, 2, 4, false)).toEqual({ kind: 'wait', waiting: [rows[1]] });
    expect(turnStep([row(1, 4, 4), row(2, 4, 4)], 1, 4, true)).toEqual({ kind: 'advance', forced: false });
  });

  it('counts a seat already on the next turn as ended', () => {
    expect(turnStep([row(1, 4, 4), row(2, 5)], 1, 4, true)).toEqual({ kind: 'advance', forced: false });
  });

  it('waits for a phone that doesn’t say its turn, until the host moves the table on', () => {
    const rows = [row(1, 4, 4), row(2, null)];
    expect(turnStep(rows, 1, 4, true).kind).toBe('wait');
    const moved = [row(1, 4, 4, 4), row(2, null)];
    expect(turnStep(moved, 1, 4, true)).toEqual({ kind: 'advance', forced: true });
    // A phone that hadn't ended moves on too.
    expect(turnStep([row(1, 5, null, 4), row(3, 4)], 3, 4, false)).toEqual({ kind: 'advance', forced: true });
  });

  it('moves straight to the table’s turn when two or more behind', () => {
    expect(turnStep([row(1, 9), row(2, 1)], 2, 1, false)).toEqual({ kind: 'catchUp', turn: 9 });
    expect(turnStep([row(1, 9), row(2, 8)], 2, 8, false).kind).toBe('wait');
  });

  it('plays alone: ending the turn moves it on', () => {
    expect(turnStep([row(1, 2, 2)], 1, 2, true)).toEqual({ kind: 'advance', forced: false });
  });
});

describe('ending a turn in a shared game', () => {
  it('waits with the marker’s move, can be undone, and records it when the turn moves on', () => {
    let g = newGame('west', 7);
    g = reducer(g, { type: 'markEnded', astPosition: 2, score: 7, at: 'x' });
    expect(g.ended).toEqual({ turn: 1, astPosition: 2, score: 7, at: 'x' });
    expect(g.turn).toBe(1);
    expect(reducer(g, { type: 'undoEnded' }).ended).toBeNull();
    g = reducer(g, { type: 'endTurn', astPosition: 2, score: 7, at: 'x' });
    expect(g).toMatchObject({ turn: 2, ended: null, board: { astPosition: 2 } });
    expect(g.turns).toHaveLength(1);
  });

  it('keeps a waiting end only for the turn the phone is on', () => {
    expect(loadTurns({ turn: 3, ended: { turn: 3, astPosition: 4, score: 9, at: 'x' } }).ended).toEqual({ turn: 3, astPosition: 4, score: 9, at: 'x' });
    expect(loadTurns({ turn: 4, ended: { turn: 3, astPosition: 4, score: 9, at: 'x' } }).ended).toBeNull();
  });

  it('records the host moving the table on', () => {
    const g = reducer(reducer(newGame('west', 7), { type: 'setTurn', turn: 5 }), { type: 'moveTableOn', turn: 5 });
    expect(g.movedOn).toBe(5);
    expect(loadTurns({ turn: 6, movedOn: 5 }).movedOn).toBe(5);
  });
});
