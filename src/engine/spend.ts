// Paying for a purchase: what gives up the least value, and no more commodity cards left in hand
// than the hand limit allows.
import { commoditiesFor, commodityById, rulesFor, setValue } from '../data';
import type { GameState } from './game';
import { buildingsOn, costSummary, fundsBreakdown, type FundsBreakdown } from './selectors';

/** What is turned in for a purchase. */
export interface Spend {
  /** Commodity id -> number of cards turned in. */
  cards: Record<string, number>;
  treasury: number;
}

const BASE_HAND_LIMIT = 8;
const HAND_LIMIT_CHANGES = {
  we: { Roadbuilding: 1 },
  fe: { 'Paper Money': 1, 'Postal System': 1, Horsemanship: -1 },
} as const;

/** Commodity cards you may have after buying, counting the Advances in this purchase. */
export function handLimit(state: GameState): number {
  const changes: Record<string, number> = HAND_LIMIT_CHANGES[rulesFor(state.block).rules];
  const names = new Set([...state.owned, ...state.considering]);
  return [...names].reduce((limit, n) => limit + (changes[n] ?? 0), BASE_HAND_LIMIT);
}

/** Cultural Heritage and buildings marked for sacrifice: the cards that can join an incomplete set. */
function wildcards(state: GameState): { heritage: number; buildings: string[] } {
  const { sacrificing, controlled } = state.buildings;
  return {
    heritage: state.heritage.has && state.heritage.use ? 1 : 0,
    buildings: buildingsOn(state) ? sacrificing.filter((id) => controlled.includes(id)) : [],
  };
}

interface Counted {
  breakdown: FundsBreakdown;
  heritage: boolean;
  buildings: string[];
}

/** What the turned-in cards count for using up to `count` wildcards: Cultural Heritage first, then buildings. */
function countCards(state: GameState, cards: Record<string, number>, count: number): Counted {
  const w = wildcards(state);
  const heritage = count > 0 && w.heritage === 1;
  const buildings = w.buildings.slice(0, count - (heritage ? 1 : 0));
  const breakdown = fundsBreakdown({
    ...state,
    funding: { hand: cards, held: [], treasury: 0 },
    heritage: { ...state.heritage, use: heritage },
    buildings: { ...state.buildings, sacrificing: buildings },
  });
  return { breakdown, heritage, buildings };
}

/**
 * The suggested payment. Kept sets are left alone. In order: as few wildcards as will do, then
 * the least value given up, counting the value the hand loses and the treasury spent, both in
 * payment points. Turning in a whole set gives up exactly what it pays, so it beats treasury when
 * it covers more of the cost than part of a set would; part of a set loses more than it pays, so
 * treasury covers what a partial set would. A tie goes to the least treasury, then the fewest
 * cards. Cards are turned in beyond the cost when that gives up less, or to get down to the hand
 * limit. When the cost can't be covered, everything not kept is returned.
 */
export function suggestSpend(state: GameState): Spend {
  const { hand, held, treasury } = state.funding;
  const due = costSummary(state).total;
  const multiplier = fundsBreakdown(state).treasuryMultiplier;
  const deck = new Map(commoditiesFor(state.block, state.playerCount).map((c) => [c.id, c]));
  const piles = Object.entries(hand)
    .filter(([id, n]) => n > 0 && !held.includes(id))
    .map(([id, n]) => ({ id, n, value: (deck.get(id) ?? commodityById(id))?.value ?? 0 }))
    .sort((a, b) => b.value - a.value);
  const inHand = Object.values(hand).reduce((t, n) => t + n, 0);
  // after[i]: cards in piles i and later.
  const after = piles.map((_, i) => piles.slice(i).reduce((t, p) => t + p.n, 0)).concat(0);
  const mustSpend = Math.min(Math.max(0, inHand - handLimit(state)), after[0]);
  const w = wildcards(state);
  const maxWild = w.heritage + w.buildings.length;
  const substitutes = state.owned.includes(rulesFor(state.block).setSubstitute.advance);

  for (let wild = 0; wild <= maxWild; wild++) {
    let best: { spend: Spend; given: number; count: number } | null = null;
    const take = piles.map(() => 0);
    const visit = (i: number, loss: number, count: number, plain: number) => {
      // Value lost from the hand is part of what is given up, so it alone can rule a branch out.
      if (best && loss > best.given) return;
      if (count + after[i] < mustSpend) return;
      if (i < piles.length) {
        const { n, value } = piles[i];
        for (let k = 0; k <= n; k++) {
          take[i] = k;
          visit(i + 1, loss + setValue(value, n) - setValue(value, n - k), count + k, plain + setValue(value, k));
        }
        take[i] = 0;
        return;
      }
      const cards = Object.fromEntries(piles.map((p, j) => [p.id, take[j]] as const).filter(([, k]) => k > 0));
      const worth = wild > 0 || substitutes ? countCards(state, cards, wild).breakdown.cards : plain;
      const tokens = Math.ceil(Math.max(0, due - worth) / multiplier);
      if (tokens > treasury) return;
      const given = loss + tokens * multiplier;
      if (
        !best ||
        given < best.given ||
        (given === best.given && (tokens < best.spend.treasury || (tokens === best.spend.treasury && count < best.count)))
      )
        best = { spend: { cards, treasury: tokens }, given, count };
    };
    visit(0, 0, 0, 0);
    // `best` is only assigned inside `visit`, which TypeScript doesn't follow.
    const found = best as { spend: Spend } | null;
    if (found) return found.spend;
  }
  return { cards: Object.fromEntries(piles.map((p) => [p.id, p.n])), treasury };
}

export interface SpendReview {
  due: number;
  cards: number;
  treasuryValue: number;
  /** Still owed. */
  short: number;
  /** Paid beyond the cost; no change is given. */
  over: number;
  /** Commodity cards left in hand afterwards. */
  left: number;
  limit: number;
  heritage: boolean;
  buildings: string[];
  breakdown: FundsBreakdown;
  ok: boolean;
}

/** Whether a payment covers the cost and leaves a legal hand. */
export function reviewSpend(state: GameState, spend: Spend): SpendReview {
  const { hand, treasury } = state.funding;
  const valid =
    spend.treasury >= 0 && spend.treasury <= treasury && Object.entries(spend.cards).every(([id, n]) => n >= 0 && n <= (hand[id] ?? 0));
  const due = costSummary(state).total;
  const treasuryValue = spend.treasury * fundsBreakdown(state).treasuryMultiplier;
  const w = wildcards(state);
  // Use only as many wildcards as it takes to cover the cost.
  let counted = countCards(state, spend.cards, 0);
  for (let n = 1; n <= w.heritage + w.buildings.length && counted.breakdown.cards + treasuryValue < due; n++) {
    const next = countCards(state, spend.cards, n);
    if (next.breakdown.cards > counted.breakdown.cards) counted = next;
  }
  const { breakdown } = counted;
  const paid = breakdown.cards + treasuryValue;
  const left = Object.entries(hand).reduce((t, [id, n]) => t + n - (spend.cards[id] ?? 0), 0);
  const limit = handLimit(state);
  const used = breakdown.buildingCards?.used ?? 0;
  const heritage = counted.heritage && used > 0;
  const buildings = counted.buildings.slice(0, Math.max(0, used - (heritage ? 1 : 0)));
  return {
    due,
    cards: breakdown.cards,
    treasuryValue,
    short: Math.max(0, due - paid),
    over: Math.max(0, paid - due),
    left,
    limit,
    heritage,
    buildings,
    breakdown,
    ok: valid && paid >= due && left <= limit,
  };
}
