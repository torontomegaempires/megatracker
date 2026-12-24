// Rules for the start of the sequence of play: Tax Collection and the census taken in Population
// Expansion, which sets the order of movement.
import { compareAst, nationByName, rulesFor } from '../data';
import type { GameState } from './game';
import { owns, tokenCount } from './selectors';

/** The tax rate everyone starts with: tokens from stock to treasury for each city. */
export const BASE_TAX_RATE = 2;

/** Advances that change tax collection, by the rules a game is played under. */
const TAX_ADVANCES = {
  we: { lower: ['Coinage'], raise: ['Coinage', 'Monarchy'], noRevolt: 'Democracy', exempt: null },
  fe: { lower: [], raise: ['Administrative System'], noRevolt: 'Advanced Tax System', exempt: 'School of Principle' },
} as const;

const taxAdvances = (state: GameState) => TAX_ADVANCES[rulesFor(state.block).rules];

/** Tax rates you may choose this turn: 2, plus 1 with Coinage and 3 with Coinage, Monarchy or Administrative System. */
export function taxRates(state: GameState): number[] {
  const t = taxAdvances(state);
  const rates = [BASE_TAX_RATE];
  if (t.lower.some((n) => owns(state, n))) rates.unshift(BASE_TAX_RATE - 1);
  if (t.raise.some((n) => owns(state, n))) rates.push(BASE_TAX_RATE + 1);
  return rates;
}

export interface TaxDue {
  rate: number;
  /** Cities that pay: School of Principle exempts 2. */
  taxedCities: number;
  /** The Advance that exempts cities from tax, when you own it. */
  exemptBy: string | null;
  due: number;
  /** What stock can pay: tax goes from stock to treasury. */
  collected: number;
  /** Tokens due that stock can't pay: a tax revolt, unless `protectedBy`. */
  short: number;
  /** The Advance that stops your cities revolting over a shortage, when you own it. */
  protectedBy: string | null;
}

export function taxDue(state: GameState, rate: number): TaxDue {
  const t = taxAdvances(state);
  const exemptBy = t.exempt && owns(state, t.exempt) ? t.exempt : null;
  const taxedCities = Math.max(0, state.board.cities - (exemptBy ? 2 : 0));
  const due = Math.max(0, Math.round(rate)) * taxedCities;
  const collected = Math.min(due, tokenCount(state).stock);
  return {
    rate,
    taxedCities,
    exemptBy,
    due,
    collected,
    short: due - collected,
    protectedBy: owns(state, t.noRevolt) ? t.noRevolt : null,
  };
}

/**
 * Population Expansion's usual amount: every token on the map doubles, as far as stock allows.
 * An expansion already made this turn is left out, so the suggestion stays the same after one.
 */
export function expansionDefault(state: GameState): number {
  const back = state.expanded?.turn === state.turn ? state.expanded.added : 0;
  const tokens = Math.max(0, state.board.tokens - back);
  const stock = Math.max(0, tokenCount(state).stock + back);
  return Math.min(tokens, stock);
}

/** A seat in the order of movement. */
export interface CensusEntry {
  id: string;
  nation: string;
  /** Tokens on the map at this turn's census, or null when the seat hasn't counted yet. */
  census: number | null;
  /** Holds Military (West/East) or Military Strategy (Far East): moves after everyone without. */
  movesLast: boolean;
}

/** Advances whose holders move after every player without one: Military, and The Far East's Military Strategy. */
export const MOVE_LAST_ADVANCES = ['Military', 'Military Strategy'] as const;

/** Whether a player with these Advances moves after those without Military or Military Strategy. */
export function movesLast(owned: readonly string[]): boolean {
  return MOVE_LAST_ADVANCES.some((n) => owned.includes(n));
}

/** Orders two nations by A.S.T. rank, for settling ties; unknown nations go last. */
function byAstRank(a: string, b: string): number {
  const [x, y] = [nationByName(a), nationByName(b)];
  if (x && y) return compareAst(x, y);
  return Number(!x) - Number(!y) || a.localeCompare(b);
}

/**
 * The order of movement: players holding Military or Military Strategy move after everyone
 * without; within each group the largest census moves first, and ties go to the nation earlier
 * on the A.S.T. Seats that haven't counted this turn are kept apart, in A.S.T. order.
 */
export function movementOrder<T extends CensusEntry>(entries: T[]): { order: T[]; uncounted: T[] } {
  const byAst = (a: T, b: T) => byAstRank(a.nation, b.nation);
  const order = entries
    .filter((e) => e.census !== null)
    .sort((a, b) => Number(a.movesLast) - Number(b.movesLast) || b.census! - a.census! || byAst(a, b));
  const uncounted = entries.filter((e) => e.census === null).sort(byAst);
  return { order, uncounted };
}

/** A seat as the table's turn sees it. */
export interface TurnSeat {
  seat: number;
  /** The turn the seat's phone is on; null when it doesn't say (an older phone). */
  turn: number | null;
  /** The turn the seat has ended and is waiting on, if any. */
  ended: number | null;
  /** The host moved the table on past this turn. */
  movedOn: number | null;
}

export type TurnStep<T> =
  /** Stay on the turn: these seats haven't ended it yet. */
  | { kind: 'wait'; waiting: T[] }
  /** Every seat has ended the turn, or the host moved the table on: start the next one. */
  | { kind: 'advance'; forced: boolean }
  /** This phone is well behind the table (it joined late, or was away): go straight to `turn`. */
  | { kind: 'catchUp'; turn: number };

/**
 * What this phone does about its turn, given every seat at the table (this one included, as it
 * stands on this phone). A turn moves on once every seat has ended it; a seat already on a later
 * turn has. The host can move the table on without waiting. A phone two or more turns behind
 * the table jumps to the table's turn rather than ending each turn it missed.
 */
export function turnStep<T extends TurnSeat>(rows: T[], me: number, turn: number, endedHere: boolean): TurnStep<T> {
  const tableTurn = Math.max(0, ...rows.map((r) => r.turn ?? 0));
  if (!endedHere && tableTurn >= turn + 2) return { kind: 'catchUp', turn: tableTurn };
  if (rows.some((r) => (r.movedOn ?? 0) >= turn)) return { kind: 'advance', forced: true };
  const waiting = rows.filter((r) => (r.seat === me ? !endedHere : !((r.turn ?? 0) > turn || (r.ended ?? 0) >= turn)));
  return waiting.length === 0 ? { kind: 'advance', forced: false } : { kind: 'wait', waiting };
}
