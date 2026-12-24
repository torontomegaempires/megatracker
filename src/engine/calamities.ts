import type { Calamity, RuleSet } from '../data';
import { BLOCKS, rulesFor } from '../data';
import type { GameState } from './game';

/**
 * Calamity effects as numbers, so the app can show what a calamity does to you with the
 * Advances you own. Written from the calamity cards and the Advance texts in the generated
 * interactions: an Advance whose effect is a number is a modifier here, and one whose effect
 * cannot be counted (Engineering against Volcanic Eruption, say) is shown as a note instead.
 * An effect that doesn't say "as primary victim" or "as secondary victim" applies to both.
 */

/** How many cities you have, or null when none are entered on the Cities tab. */
type Base = number | ((cities: number) => number | null);

interface QuantityDef {
  id: string;
  label: string;
  base: Base;
  /** Shown instead of the number when the base needs a city count that isn't entered. */
  unknown?: string;
  /** More is better (cities or unit points you keep); otherwise less is better. */
  higherIsBetter?: boolean;
  /** Show with a plus sign (an increase to a rate). */
  signed?: boolean;
}

interface EffectDef {
  quantities: QuantityDef[];
  /** Advance -> quantity id -> change. */
  mods: Record<string, Record<string, number>>;
}

const twiceCities: Base = (n) => (n > 0 ? 2 * n : null);
const rebellion: Base = (n) => (n <= 0 ? null : n < 4 ? 0 : n < 6 ? 1 : n < 8 ? 2 : 3);

const q = (id: string, label: string, base: Base, extra: Partial<QuantityDef> = {}): QuantityDef => ({ id, label, base, ...extra });

const EFFECTS: Record<RuleSet, Record<string, EffectDef>> = {
  we: {
    Treachery: { quantities: [q('cities', 'Cities annexed', 1)], mods: { Diplomacy: { cities: 1 } } },
    'Slave Revolt': {
      quantities: [q('rate', 'Increase to your city support rate', 2, { signed: true })],
      mods: { Enlightenment: { rate: -1 }, Mythology: { rate: -1 }, Mining: { rate: 1 } },
    },
    Famine: {
      quantities: [q('damage', 'Damage', 10), q('damage2', 'Damage as a secondary victim', 5)],
      mods: { Agriculture: { damage: 5 }, Calendar: { damage: -5, damage2: -5 }, Pottery: { damage: -5, damage2: -5 } },
    },
    Superstition: {
      quantities: [q('cities', 'Cities reduced', 3)],
      mods: { Deism: { cities: -1 }, Enlightenment: { cities: -1 }, Mysticism: { cities: -1 }, 'Universal Doctrine': { cities: 1 } },
    },
    Flood: {
      quantities: [
        q('damage', 'Damage on the flood plain', 15),
        q('damage2', 'Damage as another player on it', 5),
        q('coastal', 'Coastal damage, if not on a flood plain', 5),
      ],
      mods: { Engineering: { damage: -5, damage2: -5, coastal: -5 } },
    },
    'Barbarian Hordes': {
      quantities: [q('tokens', 'Barbarian tokens', 15)],
      mods: { Monarchy: { tokens: -5 }, Politics: { tokens: 5 }, 'Provincial Empire': { tokens: 5 } },
    },
    'Civil War': {
      quantities: [q('kept', 'Unit points you keep', 35, { higherIsBetter: true })],
      mods: { Democracy: { kept: 10 }, 'Drama and Poetry': { kept: 5 }, Music: { kept: 5 }, Military: { kept: -5 }, Philosophy: { kept: -5 } },
    },
    Epidemic: {
      quantities: [q('damage', 'Damage', 15), q('damage2', 'Damage as a secondary victim', 10)],
      mods: {
        Anatomy: { damage2: -5 },
        Enlightenment: { damage: -5 },
        Medicine: { damage: -5, damage2: -5 },
        Roadbuilding: { damage: 5 },
        'Trade Empire': { damage: 5 },
      },
    },
    Cyclone: {
      quantities: [q('cities', 'Cities reduced', 3), q('cities2', 'Cities reduced as another player at that sea', 2)],
      mods: { Calendar: { cities: -2, cities2: -2 }, Masonry: { cities: -1, cities2: -1 }, 'Trade Empire': { cities: 1, cities2: 1 } },
    },
    'Civil Disorder': {
      quantities: [q('kept', 'Cities not reduced', 3, { higherIsBetter: true })],
      mods: {
        'Advanced Military': { kept: -1 },
        Democracy: { kept: 1 },
        'Drama and Poetry': { kept: 1 },
        Law: { kept: 1 },
        Music: { kept: 1 },
        'Naval Warfare': { kept: -1 },
      },
    },
    Tyranny: {
      quantities: [q('units', 'Unit points annexed', 15)],
      mods: { Law: { units: -5 }, Monarchy: { units: 5 }, 'Provincial Empire': { units: 5 }, Sculpture: { units: -5 } },
    },
    Iconoclasm: {
      quantities: [q('cities', 'Cities reduced', 4), q('cities2', 'Cities reduced as a secondary victim', 1)],
      mods: { Monotheism: { cities: 1, cities2: 1 }, Philosophy: { cities: -2, cities2: -2 }, Theology: { cities: -3, cities2: -3 } },
    },
    Corruption: {
      quantities: [q('value', 'Face value to discard', 10)],
      mods: { Coinage: { value: 5 }, Law: { value: -5 }, 'Wonder of the World': { value: 5 } },
    },
    Piracy: {
      quantities: [q('cities', 'Coastal cities lost', 2), q('cities2', 'Coastal cities lost as a secondary victim', 1)],
      mods: { Cartography: { cities: 1 }, 'Naval Warfare': { cities: -1, cities2: -1 } },
    },
    Regression: {
      quantities: [q('steps', 'Steps back on the A.S.T.', 1)],
      mods: { Fundamentalism: { steps: 1 }, Library: { steps: -1 } },
    },
  },
  fe: {
    Betrayal: { quantities: [q('areas', 'Areas annexed', 1)], mods: { 'Mechanical Clock': { areas: 1 } } },
    Rebellion: {
      quantities: [q('cities', 'Cities reduced', rebellion, { unknown: '1–3' })],
      mods: { 'The Great Wall': { cities: 1 }, Theater: { cities: -1 } },
    },
    Drought: {
      quantities: [q('cities', 'Cities reduced', 2), q('cities2', 'Cities reduced as a secondary victim', 1), q('damage', 'Damage', 5)],
      mods: { 'Pound Lock': { cities: -1, cities2: -1 }, 'Water Conservation': { damage: -5 } },
    },
    'Raging River': {
      quantities: [q('damage', 'Damage', 10), q('damage2', 'Damage downstream', 5)],
      mods: { Horsemanship: { damage: -5, damage2: -5 }, 'Pound Lock': { damage: -5, damage2: -5 } },
    },
    'Barbarian Hordes': {
      quantities: [q('tokens', 'Barbarian tokens', 15)],
      mods: { 'Postal System': { tokens: 5 }, 'Religious Conversion': { tokens: 5 } },
    },
    'Splintered Empire': {
      quantities: [q('units', 'Unit points annexed', twiceCities, { unknown: '2 × cities' })],
      mods: {
        Feudalism: { units: -5 },
        Gunpowder: { units: 5 },
        'Military Strategy': { units: 5 },
        'Performing Arts': { units: -5 },
        Theater: { units: -5 },
      },
    },
    Epidemic: {
      quantities: [q('damage', 'Damage', 15), q('damage2', 'Damage as a secondary victim', 10)],
      mods: {
        Alchemy: { damage2: -5 },
        Horsemanship: { damage: 5 },
        Pharmacology: { damage: -5, damage2: -5 },
        'Primal Philosophy': { damage: -5 },
        'Silk Routes': { damage: 5 },
      },
    },
    Typhoon: {
      quantities: [q('cities', 'Cities reduced', 3), q('cities2', 'Cities reduced as another player at that sea', 1)],
      mods: { Pharmacology: { cities: -1, cities2: -1 }, 'Rigging and Knotting': { cities: -1 } },
    },
    'Civil Disorder': {
      quantities: [q('kept', 'Cities not reduced', 3, { higherIsBetter: true })],
      mods: { 'Advanced Tax System': { kept: -1 }, Literature: { kept: 2 }, Shamanism: { kept: 1 }, 'Spiritual Guidance': { kept: 1 } },
    },
    Intrigue: {
      quantities: [q('units', 'Unit points annexed', twiceCities, { unknown: '2 × cities' })],
      mods: { Alchemy: { units: -5 }, Feudalism: { units: 5 }, 'Political Influence': { units: 5 }, 'The Four Arts': { units: -5 } },
    },
    Superstition: {
      quantities: [q('cities', 'Cities reduced', 3)],
      mods: { 'Court Culture': { cities: -1 }, 'Peaceful Integration': { cities: 1 }, Shamanism: { cities: -1 }, 'Syllabic Script': { cities: -1 } },
    },
    Iconoclasm: {
      quantities: [q('cities', 'Cities reduced', 4), q('cities2', 'Cities reduced as a secondary victim', 1)],
      mods: {
        'Esoteric Doctrine': { cities: 1 },
        'Movable Type Printing': { cities: 1 },
        'Performing Arts': { cities: -1, cities2: -1 },
        'Spiritual Guidance': { cities: -1, cities2: -1 },
        'Syllabic Script': { cities: -1 },
      },
    },
    Extortion: {
      quantities: [q('value', 'Value to discard', 15)],
      mods: { 'Administrative System': { value: 5 }, 'Court Culture': { value: 5 }, 'Paper Money': { value: -5 } },
    },
    'Pirate Invasion': {
      quantities: [q('cities', 'Cities replaced', 2), q('cities2', 'Cities replaced as a secondary victim', 1)],
      mods: { 'Military Strategy': { cities: -1, cities2: -1 }, 'The Pinnacle Temple': { cities: 1 } },
    },
    Regression: {
      quantities: [q('steps', 'Steps back on the A.S.T.', 1)],
      mods: { Standardization: { steps: -1 } },
    },
  },
};

export type Tone = 'better' | 'worse' | 'normal';

export interface EffectValue {
  label: string;
  /** The number with the Advances you own, or null when it needs a city count you haven't entered. */
  value: number | null;
  base: number | null;
  text: string;
  baseText: string;
  tone: Tone;
  /** Owned Advances that change this value, with their change. */
  changes: { advance: string; delta: number }[];
}

export interface EffectNote {
  advance: string;
  text: string;
  tone: Tone;
}

export interface CalamityEffect {
  values: EffectValue[];
  /** Owned Advances that change the calamity in a way that isn't a number. */
  notes: EffectNote[];
}

const owns = (state: GameState, name: string) => state.owned.includes(name);

function format(def: QuantityDef, n: number | null, delta: number): string {
  if (n === null) return delta === 0 ? def.unknown! : `${def.unknown} ${delta > 0 ? '+' : '−'} ${Math.abs(delta)}`;
  return def.signed && n > 0 ? `+${n}` : String(n);
}

/** What a calamity does to you with the Advances you own. */
export function calamityEffect(state: GameState, c: Calamity): CalamityEffect {
  const def = EFFECTS[rulesFor(state.block).rules][c.name];
  const modded = new Set(Object.keys(def?.mods ?? {}));
  const values: EffectValue[] = (def?.quantities ?? []).map((d) => {
    const base = typeof d.base === 'function' ? d.base(state.board.cities) : d.base;
    const changes = Object.entries(def!.mods)
      .filter(([advance, m]) => owns(state, advance) && m[d.id])
      .map(([advance, m]) => ({ advance, delta: m[d.id] }));
    const delta = changes.reduce((s, x) => s + x.delta, 0);
    const value = base === null ? null : Math.max(0, base + delta);
    const shift = base === null ? delta : value! - base;
    const tone: Tone = shift === 0 ? 'normal' : shift > 0 === !!d.higherIsBetter ? 'better' : 'worse';
    return { label: d.label, value, base, text: format(d, value, delta), baseText: format(d, base, 0), tone, changes };
  });
  const notes: EffectNote[] = c.advances
    .filter((i) => owns(state, i.advance) && !modded.has(i.advance))
    .map((i) => ({ advance: i.advance, text: i.effect, tone: i.direction === 'advantage' ? 'better' : 'worse' }));
  return { values, notes };
}

/** Advance names the effects table refers to, for checking it against the generated data. */
export function effectAdvances(rules: RuleSet): { calamity: string; advance: string }[] {
  return Object.entries(EFFECTS[rules]).flatMap(([calamity, d]) => Object.keys(d.mods).map((advance) => ({ calamity, advance })));
}

/** Whether The Silk Road's calamity chart replaces the other boxes': games with The Far East and another block. */
export const usesSilkRoadChart = (state: GameState) => !!rulesFor(state.block).combined;

export interface CalamityLimit {
  text: string;
  /** The calamities picked are more than the limit. */
  over: boolean;
}

/** How many calamities a player keeps after calamity selection, in Mega Empires' games; null in the others. */
export function calamityLimit(state: GameState): CalamityLimit | null {
  const { combination, sides } = BLOCKS[state.block];
  if (!combination) return null;
  const n = state.playerCount;
  const picked = resolveOrder(state, state.calamities);
  const major = picked.filter((c) => c.category !== 'minor').length;
  const copies = sides ? 'First discard extra copies of one calamity, keeping your own block’s. ' : n >= 12 ? 'First discard extra copies of one calamity. ' : '';
  const random = ' Discard any more at random.';
  if (n >= 12 && n <= 14) return { text: `${copies}Then keep at most 2; minor calamities aren’t used.${random}`, over: picked.length > 2 };
  if (sides) {
    const tradeable = picked.filter((c) => c.category === 'tradeable').length;
    return { text: `${copies}Then keep at most 3 major calamities, 2 of them tradeable, and any minor ones.${random}`, over: major > 3 || tradeable > 2 };
  }
  return { text: `${copies}${copies ? 'Then keep' : 'Keep'} at most 3 calamities, 2 of them major.${random}`, over: picked.length > 3 || major > 2 };
}

const MAJOR_ORDER = { minor: 0, nontradeable: 0, tradeable: 1 };

/**
 * The order calamities are resolved in: minor calamities first, by stack number, then major
 * ones by stack number, with the non-tradeable one before the tradeable one of the same stack.
 */
export function resolveOrder(state: GameState, names: string[]): Calamity[] {
  const all = rulesFor(state.block).calamities;
  return all
    .filter((c) => names.includes(c.name))
    .sort(
      (a, b) =>
        Number(a.category !== 'minor') - Number(b.category !== 'minor') ||
        a.stack - b.stack ||
        MAJOR_ORDER[a.category] - MAJOR_ORDER[b.category],
    );
}
