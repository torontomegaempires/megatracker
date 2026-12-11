import { describe, expect, it } from 'vitest';
import type { BlockId } from '../data';
import { rulesFor } from '../data';
import type { GameState } from './game';
import { loadTurns, newGame, reducer } from './game';
import { MOVE_LAST_ADVANCES, movementOrder, movesLast, taxDue, taxRates } from './sequence';

const game = (block: BlockId, { cities = 4, tokens = 30, treasury = 0, owned = [] as string[] } = {}): GameState => {
  const g = newGame(block, 5);
  return { ...g, owned, board: { ...g.board, cities, tokens }, funding: { ...g.funding, treasury } };
};

describe('tax collection', () => {
  it('names only Advances that exist in each edition', () => {
    for (const name of ['Coinage', 'Monarchy', 'Democracy']) expect(rulesFor('west').byName.has(name), name).toBe(true);
    for (const name of ['School of Principle', 'Advanced Tax System']) expect(rulesFor('fareast').byName.has(name), name).toBe(true);
  });

  it('offers rate 2, with 1 and 3 from Coinage and 3 from Monarchy', () => {
    expect(taxRates(game('west'))).toEqual([2]);
    expect(taxRates(game('west', { owned: ['Coinage'] }))).toEqual([1, 2, 3]);
    expect(taxRates(game('west', { owned: ['Monarchy'] }))).toEqual([2, 3]);
    expect(taxRates(game('fareast'))).toEqual([2]);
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
  it('sets population on the map and counts it as checked', () => {
    let g = reducer(game('west'), { type: 'endTurn', astPosition: 2, score: 0, at: '2026-12-11T20:00:00Z' });
    g = reducer(g, { type: 'takeCensus', count: 30 });
    expect(g.census).toEqual({ turn: 2, count: 30 });
    expect(g.setOn.tokens).toBe(2);
    g = reducer(g, { type: 'takeCensus', count: 41 });
    expect(g.board.tokens).toBe(41);
  });

  it('forgets tax and census from turns after a corrected turn', () => {
    let g = reducer(game('west'), { type: 'setTurn', turn: 5 });
    g = reducer(reducer(g, { type: 'takeCensus', count: 30 }), { type: 'collectTax', amount: 8 });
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
