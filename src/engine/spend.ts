// Paying for a purchase: only what the cost needs, complete sets and then treasury before the rest
// of the cards, and no more commodity cards left in hand than the hand limit allows.
import { commoditiesFor, commodityById, rulesFor, setValue } from '../data';
import type { GameState } from './game';
import { buildingsOn, costSummary, fundsBreakdown, type FundsBreakdown } from './selectors';

/** What is turned in for a purchase. */
export interface Spend {
  /** Commodity id -> number of cards turned in. */
  cards: Record<string, number>;
  treasury: number;
}

/** 8 cards, 9 with 12 or more players, or 10 with 21 or more. */
const baseHandLimit = (playerCount: number) => (playerCount >= 21 ? 10 : playerCount >= 12 ? 9 : 8);
const HAND_LIMIT_CHANGES = {
  we: { Roadbuilding: 1 },
  fe: { 'Paper Money': 1, 'Postal System': 1, Horsemanship: -1 },
} as const;

/** Commodity cards you may have after buying, counting the Advances in this purchase. */
export function handLimit(state: GameState): number {
  const changes: Record<string, number> = HAND_LIMIT_CHANGES[rulesFor(state.block).rules];
  const names = new Set([...state.owned, ...state.considering]);
  return [...names].reduce((limit, n) => limit + (changes[n] ?? 0), baseHandLimit(state.playerCount));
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
 * the most value left in your hand, then the least treasury, then the fewest cards. A complete
 * set (every card of that commodity in your deck) can't grow any more, so turning it in whole
 * loses nothing; it goes before treasury, while partial sets stay in hand to keep growing and
 * treasury covers the rest. Cards are turned in beyond the cost only when needed to get down to
 * the hand limit. When the cost can't be covered, everything not kept is returned.
 */
export function suggestSpend(state: GameState): Spend {
  const { hand, held, treasury } = state.funding;
  const due = costSummary(state).total;
  const multiplier = fundsBreakdown(state).treasuryMultiplier;
  const deck = new Map(commoditiesFor(state.block, state.playerCount).map((c) => [c.id, c]));
  const piles = Object.entries(hand)
    .filter(([id, n]) => n > 0 && !held.includes(id))
    .map(([id, n]) => {
      const commodity = deck.get(id) ?? commodityById(id);
      return { id, n, value: commodity?.value ?? 0, max: commodity?.max ?? 0 };
    })
    .sort((a, b) => b.value - a.value);
  const inHand = Object.values(hand).reduce((t, n) => t + n, 0);
  // after[i]: cards in piles i and later.
  const after = piles.map((_, i) => piles.slice(i).reduce((t, p) => t + p.n, 0)).concat(0);
  const mustSpend = Math.min(Math.max(0, inHand - handLimit(state)), after[0]);
  const w = wildcards(state);
  const maxWild = w.heritage + w.buildings.length;
  const substitutes = state.owned.includes(rulesFor(state.block).setSubstitute.advance);

  for (let wild = 0; wild <= maxWild; wild++) {
    let best: { spend: Spend; loss: number; count: number } | null = null;
    const take = piles.map(() => 0);
    const visit = (i: number, loss: number, count: number, plain: number) => {
      if (best && loss > best.loss) return;
      if (count + after[i] < mustSpend) return;
      if (i < piles.length) {
        const pile = piles[i];
        const { n, value, max } = pile;
        for (let k = 0; k <= n; k++) {
          take[i] = k;
          // Complete sets turned in whole have nothing left to grow into.
          const whole = max > 0 ? Math.floor(k / max) * value * max * max : 0;
          const lost = setValue(pile, n) - setValue(pile, n - k) - whole;
          visit(i + 1, loss + lost, count + k, plain + setValue(pile, k));
        }
        take[i] = 0;
        return;
      }
      const cards = Object.fromEntries(piles.map((p, j) => [p.id, take[j]] as const).filter(([, k]) => k > 0));
      const worth = wild > 0 || substitutes ? countCards(state, cards, wild).breakdown.cards : plain;
      const tokens = Math.ceil(Math.max(0, due - worth) / multiplier);
      if (tokens > treasury) return;
      if (!best || loss < best.loss || (loss === best.loss && (tokens < best.spend.treasury || (tokens === best.spend.treasury && count < best.count))))
        best = { spend: { cards, treasury: tokens }, loss, count };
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
