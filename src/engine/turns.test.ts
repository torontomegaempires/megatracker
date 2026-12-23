import { describe, expect, it } from 'vitest';
import { RULES } from '../data';
import type { Action, GameState } from './game';
import { loadTurns, MAX_TURN, newGame, reducer, staleValues } from './game';
import { checkpointScore, nextAgeChecks } from './standings';

const run = (g: GameState, ...actions: Action[]) => actions.reduce(reducer, g);
const end = (astPosition: number, score = 0, at = '2026-12-11T20:00:00Z'): Action => ({ type: 'endTurn', astPosition, score, at });
const we = RULES.we.advances;

describe('turns', () => {
  it('starts on turn 1 with every value set on turn 1 and nothing recorded', () => {
    const g = newGame('west', 5);
    expect(g.turn).toBe(1);
    expect(g.setOn).toEqual({ cities: 1, tokens: 1, treasury: 1 });
    expect(g.turns).toEqual([]);
    expect(staleValues(g)).toEqual({ cities: false, tokens: false, treasury: false });
  });

  it('ends a turn: records the checkpoint, moves the marker and starts the next turn', () => {
    let g = run(newGame('west', 5), { type: 'setBoard', board: { cities: 2, tokens: 14 } }, { type: 'setTreasury', treasury: 3 });
    g = run(g, end(2, 12));
    expect(g.turn).toBe(2);
    expect(g.board.astPosition).toBe(2);
    expect(g.turns).toEqual([{ turn: 1, phase: 'ast', cities: 2, population: 14, treasury: 3, astPos: 2, score: 12, at: '2026-12-11T20:00:00Z' }]);
    // Every value was confirmed on turn 1, so on turn 2 they are all due a check.
    expect(g.setOn).toEqual({ cities: 1, tokens: 1, treasury: 1 });
    expect(staleValues(g)).toEqual({ cities: true, tokens: true, treasury: true });
  });

  it('marks a value set this turn whenever it changes, and only that value', () => {
    let g = run(newGame('west', 5), end(2), end(3));
    expect(g.turn).toBe(3);
    g = run(g, { type: 'setBoard', board: { cities: 1 } });
    expect(g.setOn).toEqual({ cities: 3, tokens: 2, treasury: 2 });
    g = run(g, { type: 'setBoard', board: { tokens: 20 } }, { type: 'setTreasury', treasury: 4 });
    expect(g.setOn).toEqual({ cities: 3, tokens: 3, treasury: 3 });
    expect(staleValues(g)).toEqual({ cities: false, tokens: false, treasury: false });
  });

  it('does not mark a value that was set to what it already was', () => {
    let g = run(newGame('west', 5), end(2));
    g = run(g, { type: 'setBoard', board: { cities: 0, tokensAsReserve: true } }, { type: 'setTreasury', treasury: 0 });
    expect(g.setOn).toEqual({ cities: 1, tokens: 1, treasury: 1 });
  });

  it('marks treasury when buying spends it', () => {
    let g = run(newGame('west', 0), { type: 'setTreasury', treasury: 80 }, end(2));
    g = run(g, { type: 'toggleConsider', name: 'Pottery' }, { type: 'buy' });
    expect(g.owned).toEqual(['Pottery']);
    expect(g.funding.treasury).toBeLessThan(80);
    expect(g.setOn.treasury).toBe(2);
    expect(g.setOn.cities).toBe(1);
  });

  it('keeps only the last checkpoint for a turn', () => {
    let g = run(newGame('west', 5), end(2, 5, 'a'));
    g = run(g, { type: 'setTurn', turn: 1 }, end(3, 10, 'b'), end(4, 15, 'c'));
    expect(g.turn).toBe(3);
    expect(g.turns.map((c) => [c.turn, c.astPos, c.at])).toEqual([
      [1, 3, 'b'],
      [2, 4, 'c'],
    ]);
  });

  it('sets the turn directly, never below 1, and no value is set after it', () => {
    let g = run(newGame('west', 5), end(2), end(3), { type: 'setBoard', board: { cities: 3 } });
    expect(g.setOn.cities).toBe(3);
    g = run(g, { type: 'setTurn', turn: 2 });
    expect(g.turn).toBe(2);
    expect(g.setOn).toEqual({ cities: 2, tokens: 2, treasury: 2 });
    expect(g.turns).toHaveLength(2);
    expect(run(g, { type: 'setTurn', turn: 0 }).turn).toBe(1);
  });

  it('never goes past turn 60, the most Mega Games accepts', () => {
    expect(MAX_TURN).toBe(60);
    const g = run(newGame('west', 5), { type: 'setTurn', turn: 61 });
    expect(g.turn).toBe(60);
    const ended = run(g, end(2));
    expect(ended.turn).toBe(60);
    expect(ended.turns.map((c) => c.turn)).toEqual([60]);
    expect(loadTurns({ turn: 99, turns: [{ turn: 99, phase: 'ast', cities: 0, population: 1, treasury: 0, astPos: 2, score: 5, at: 'x' }] })).toMatchObject({
      turn: 60,
      turns: [{ turn: 60 }],
    });
  });
});

describe('loading turns', () => {
  it('starts an older save on turn 1 with every value set on turn 1', () => {
    expect(loadTurns({})).toEqual({ turn: 1, setOn: { cities: 1, tokens: 1, treasury: 1 }, turns: [], taxed: null, expanded: null, census: null, built: null, reduced: null, boatBuild: null, boatUpkeep: null, ended: null, movedOn: null });
  });

  it('keeps a saved turn and log, dropping broken checkpoints and values set after the turn', () => {
    const good = { turn: 1, phase: 'ast', cities: 2, population: 10, treasury: 1, astPos: 2, score: 7, at: 'x' };
    const loaded = loadTurns({
      turn: 3,
      setOn: { cities: 2, tokens: 5, treasury: 'no' },
      turns: [good, { ...good, phase: 'tax' }, { ...good, phase: 'movement' }, { ...good, score: null }, null],
    });
    expect(loaded.turn).toBe(3);
    expect(loaded.setOn).toEqual({ cities: 2, tokens: 3, treasury: 1 });
    expect(loaded.turns).toEqual([good, { ...good, phase: 'tax' }]);
  });
});

describe('end-of-turn score and age', () => {
  it('scores the move to the new A.S.T. position', () => {
    const g = run(newGame('west', 5), { type: 'setBoard', board: { cities: 3 } });
    expect(checkpointScore(g, 'basic', 3)).toBe(3 + 10);
  });

  it('adds the solo Late Iron Age bonus only when no other seat is there', () => {
    const g = newGame('west', 5);
    const table = (...positions: number[]) => ({ nation: 'Rome', playerCount: 5, others: positions.map((astPosition) => ({ nation: 'Egypt', astPosition })) });
    expect(checkpointScore(g, 'basic', 16, table(10, 12))).toBe(75 + 5);
    expect(checkpointScore(g, 'basic', 16, table(16))).toBe(75);
    // Mega Empires with 12 or more: one from each trade block earns it.
    const mega = { nation: 'Rome', playerCount: 12, others: [{ nation: 'Persia', astPosition: 16 }] };
    expect(checkpointScore(newGame('mega', 12), 'basic', 16, mega)).toBe(75 + 5);
  });

  it('checks the next age against cities and Advances', () => {
    // Expert: Early Bronze Age needs 3 cities; with them, Middle Bronze Age needs 3 cities and 5 VP.
    let g = run(newGame('west', 5), { type: 'setBoard', board: { cities: 2 } });
    expect(nextAgeChecks(g, 'expert')).toMatchObject({ age: { name: 'Early Bronze Age' }, checks: [{ label: '3 cities', ok: false, have: 2 }] });

    const six = we.filter((a) => a.vp === 6).map((a) => a.name);
    g = run(g, { type: 'setBoard', board: { cities: 3 } });
    g = { ...g, owned: [six[0]] };
    const next = nextAgeChecks(g, 'expert')!;
    expect(next.age.name).toBe('Late Bronze Age');
    expect(next.checks).toEqual([
      { label: '4 cities', ok: false, have: 3 },
      { label: '12 Advances', ok: false, have: 1 },
    ]);
  });

  it('says nothing once the Late Iron Age is reached', () => {
    const owned = we.filter((a) => a.price >= 200).map((a) => a.name);
    const g = { ...newGame('west', 5), owned, board: { ...newGame('west', 5).board, cities: 9 } };
    expect(nextAgeChecks(g, 'basic')).toBeNull();
  });
});
