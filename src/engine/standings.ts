import type { Advance, BlockId, Credits, RuleSet } from '../data';
import { buildingIn, COLORS, nationByName, rulesFor } from '../data';
import type { GameState } from './game';
import { MAX_TURN, TOKEN_POOL } from './game';
import type { AstAge } from './selectors';
import { ageProgress, astAges, buildingsOn, pointsForBuildings } from './selectors';

/** The A.S.T. guide a shared game scores eras with. */
export type SharedAstMode = 'basic' | 'expert';

/** Succession marker positions run from 1 (the start of the Stone Age) up. */
export const AST_START = 1;
export const AST_MAX = 20;
/** The first space of the Late Iron Age: reaching it alone earns the solo A.S.T. bonus. */
export const LATE_IRON_AGE_POSITION = 16;
export const SOLO_AST_BONUS = 5;
export const MAX_CITIES = 9;

/** What a player's phone shares with the rest of the table: only what the score and era need. */
export interface SeatSnapshot {
  owned: string[];
  cities: number;
  astPosition: number;
  /** The player's special buildings, or null when the game doesn't use them. */
  buildings: { civ: string | null; owned: string | null; controlled: string[] } | null;
  /**
   * What each held card's credit choices added, net, by card name (only cards with a change). Sent
   * on to Mega Games as each Advance's credit split and token changes. Not part of the score.
   */
  creditPicks?: Record<string, Partial<Credits>>;
  /** The player's latest census, for the table's order of movement. Not part of the score. */
  census?: { turn: number; count: number } | null;
  /** The turn the player has ended and is waiting on the table for. */
  ended?: number | null;
  /** The host moved the table on past this turn. */
  movedOn?: number | null;
}

/** The non-zero credit picks of cards in `owned`, by card name. */
function heldPicks(owned: string[], picks: Record<string, Partial<Credits>>): Record<string, Partial<Credits>> {
  const out: Record<string, Partial<Credits>> = {};
  for (const name of owned) {
    const p = picks[name];
    if (!p) continue;
    const kept: Partial<Credits> = {};
    for (const c of COLORS) {
      const v = p[c];
      if (typeof v === 'number' && Number.isInteger(v) && v !== 0) kept[c] = v;
    }
    if (Object.keys(kept).length > 0) out[name] = kept;
  }
  return out;
}

export function snapshotOf(state: GameState): SeatSnapshot {
  const { civ, owned, controlled } = state.buildings;
  return {
    owned: [...state.owned],
    creditPicks: heldPicks(state.owned, state.creditPicks ?? {}),
    cities: state.board.cities,
    astPosition: state.board.astPosition,
    buildings: buildingsOn(state) ? { civ, owned, controlled: [...controlled] } : null,
    census: state.census ? { ...state.census } : null,
    ended: state.ended?.turn ?? null,
    movedOn: state.movedOn,
  };
}

const clampInt = (v: unknown, min: number, max: number, fallback: number) =>
  typeof v === 'number' && Number.isFinite(v) ? Math.max(min, Math.min(max, Math.round(v))) : fallback;

/** A snapshot sent by a phone, keeping only Advances, buildings and numbers that make sense for this block. */
export function cleanSnapshot(block: BlockId, raw: unknown): SeatSnapshot {
  const s = (raw ?? {}) as Partial<Record<keyof SeatSnapshot, unknown>>;
  const rules = rulesFor(block);
  const owned = Array.isArray(s.owned) ? [...new Set(s.owned.filter((n): n is string => typeof n === 'string' && rules.byName.has(n)))] : [];
  let buildings: SeatSnapshot['buildings'] = null;
  if (s.buildings && typeof s.buildings === 'object') {
    const b = s.buildings as Record<string, unknown>;
    const known = (id: unknown): id is string => !!buildingIn(block, id);
    buildings = {
      civ: known(b.civ) ? b.civ : null,
      owned: known(b.owned) ? b.owned : null,
      controlled: Array.isArray(b.controlled) ? [...new Set(b.controlled.filter(known))] : [],
    };
  }
  const c = (s.census && typeof s.census === 'object' ? s.census : {}) as Record<string, unknown>;
  const census =
    typeof c.turn === 'number' && typeof c.count === 'number' && Number.isFinite(c.turn) && Number.isFinite(c.count)
      ? { turn: clampInt(c.turn, 1, MAX_TURN, 1), count: clampInt(c.count, 0, TOKEN_POOL, 0) }
      : null;
  const turnOrNull = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) && v >= 1 ? clampInt(v, 1, MAX_TURN, 1) : null);
  const picks = s.creditPicks && typeof s.creditPicks === 'object' && !Array.isArray(s.creditPicks) ? (s.creditPicks as Record<string, Partial<Credits>>) : {};
  return {
    owned,
    creditPicks: heldPicks(owned, picks),
    cities: clampInt(s.cities, 0, MAX_CITIES, 0),
    astPosition: clampInt(s.astPosition, AST_START, AST_MAX, AST_START),
    buildings,
    census,
    ended: turnOrNull(s.ended),
    movedOn: turnOrNull(s.movedOn),
  };
}

/** The Far East Advance that counts as a city when checking an age's requirements. */
const CITY_ADVANCE = 'The Pinnacle Temple';

const hasCityAdvance = (advances: Advance[]) => advances.some((a) => a.name === CITY_ADVANCE);

/** Cities that count toward an age's requirements: those on the map, and The Pinnacle Temple. */
const eraCities = (advances: Advance[], cities: number) => cities + (hasCityAdvance(advances) ? 1 : 0);

/**
 * The latest age whose requirements are met, cities included. Ages are taken in order, as the
 * succession marker moves: an age only counts once every earlier one is met.
 */
export function qualifiedAge(mode: SharedAstMode, rules: RuleSet, advances: Advance[], cities: number): AstAge {
  const ages = astAges(mode, rules);
  const counted = eraCities(advances, cities);
  let reached = ages[0];
  for (const a of ages) {
    if (counted < a.cities || ageProgress(a, advances) < 1) break;
    reached = a;
  }
  return reached;
}

/**
 * The A.S.T. track: the space each age starts on (Stone Age first, Late Iron Age last), and the
 * last space. Some nations' Stone or Bronze Ages run longer. The Far East has no table of its own
 * yet, so it uses the defaults.
 */
export interface AstTrack {
  starts: number[];
  last: number;
}

const TRACKS: Record<SharedAstMode, { base: AstTrack; nations: [string[], number[]][] }> = {
  basic: {
    base: { starts: [1, 6, 9, 12, 15, 16], last: 16 },
    nations: [
      [['Minoa', 'Saba'], [1, 7, 10, 12, 15, 16]],
      [['Celt', 'Carthage', 'Iberia', 'Parthia'], [1, 6, 10, 12, 15, 16]],
    ],
  },
  expert: {
    base: { starts: [1, 6, 9, 12, 15, 16], last: 17 },
    nations: [[['Minoa', 'Saba', 'Kushan', 'Iberia'], [1, 7, 9, 12, 15, 16]]],
  },
};

/** A nation's A.S.T. track under this A.S.T. */
export function astTrack(mode: SharedAstMode, nation: string | null | undefined): AstTrack {
  const { base, nations } = TRACKS[mode];
  const civ = nation ? nationByName(nation)?.civ : undefined;
  const own = civ && nations.find(([names]) => names.includes(civ));
  return own ? { starts: own[1], last: base.last } : base;
}

/** The age a space of the track belongs to. */
export function ageOfSpace(mode: SharedAstMode, rules: RuleSet, track: AstTrack, space: number): AstAge {
  let i = 0;
  track.starts.forEach((start, n) => {
    if (space >= start) i = n;
  });
  return astAges(mode, rules)[i];
}

export interface AstMove {
  from: number;
  to: number;
  /** Moves forward one space. */
  moves: boolean;
  /**
   * Expert A.S.T., with no cities on the map while the marker is in an age that needs cities:
   * the marker goes back one space.
   */
  noCities: boolean;
  /** The age of the next space, and its requirements as checked; null at the end of the track. */
  next: { space: number; age: AstAge; checks: AgeCheck[] } | null;
}

/**
 * The A.S.T. alteration: the succession marker moves one space when the player meets the
 * requirements of the age that space is in, and otherwise stays. Under the Expert A.S.T. a
 * player with no cities goes back one space instead, once their marker is in an age that needs
 * cities (the Stone Age needs none). That rule looks at the map alone: The Pinnacle Temple only
 * counts toward requirements.
 */
export function astMove(state: GameState, mode: SharedAstMode, nation: string | null | undefined): AstMove {
  const track = astTrack(mode, nation);
  const rules = rulesFor(state.block);
  const from = Math.max(AST_START, state.board.astPosition);
  if (mode === 'expert' && state.board.cities === 0 && ageOfSpace(mode, rules.rules, track, from).cities > 0) {
    return { from, to: Math.max(AST_START, from - 1), moves: false, noCities: true, next: null };
  }
  if (from >= track.last) return { from, to: from, moves: false, noCities: false, next: null };
  const space = from + 1;
  const age = ageOfSpace(mode, rules.rules, track, space);
  const advances = state.owned.map((n) => rules.byName.get(n)).filter((a): a is Advance => !!a);
  const ages = astAges(mode, rules.rules);
  const moves = ages.indexOf(qualifiedAge(mode, rules.rules, advances, state.board.cities)) >= ages.indexOf(age);
  return { from, to: moves ? space : from, moves, noCities: false, next: { space, age, checks: ageChecks(age, advances, state.board.cities) } };
}

export interface SeatScore {
  /** Advance VP, and how many Advances of each VP value. */
  advanceVP: number;
  advances: { vp1: number; vp3: number; vp6: number };
  cities: number;
  astPosition: number;
  /** 5 for each space the succession marker has moved. */
  astVP: number;
  /** Special-building VP, or 0 when the game doesn't use them. */
  buildingVP: number;
  ownsBuilding: boolean;
  controlsBuilding: boolean;
  /** Set by the standings: 5 when this player alone, or alone in their trade block, reached the Late Iron Age. */
  soloAstBonus: number;
  total: number;
  age: AstAge;
}

export function scoreSeat(block: BlockId, mode: SharedAstMode, snap: SeatSnapshot): SeatScore {
  const rules = rulesFor(block);
  const advances = snap.owned.map((n) => rules.byName.get(n)).filter((a): a is Advance => !!a);
  const count = (vp: number) => advances.filter((a) => a.vp === vp).length;
  const advanceVP = advances.reduce((t, a) => t + a.vp, 0);
  const astVP = 5 * (snap.astPosition - AST_START);
  const buildingVP = snap.buildings ? pointsForBuildings(snap.buildings).total : 0;
  return {
    advanceVP,
    advances: { vp1: count(1), vp3: count(3), vp6: count(6) },
    cities: snap.cities,
    astPosition: snap.astPosition,
    astVP,
    buildingVP,
    ownsBuilding: !!snap.buildings?.owned,
    controlsBuilding: (snap.buildings?.controlled.length ?? 0) > 0,
    soloAstBonus: 0,
    total: advanceVP + snap.cities + astVP + buildingVP,
    age: qualifiedAge(mode, rules.rules, advances, snap.cities),
  };
}

export interface SeatInput {
  id: string;
  name: string;
  nation: string;
  snapshot: SeatSnapshot;
}

export interface Standing extends SeatInput {
  /** 1 for the leader; tied scores share a rank. */
  rank: number;
  score: SeatScore;
}

/**
 * A nation's trade block in a Mega Empires game of 12 or more, or null when there are no blocks or
 * the nation is unknown. A nation keeps to its own game's block, apart from two of The West's:
 * Assyria is in the East block with 12-16 players, and Egypt with 13-14.
 */
export function tradeBlock(block: BlockId, players: number, nation: string): 'west' | 'east' | null {
  if (block !== 'mega' || players < 12) return null;
  const n = nationByName(nation);
  if (!n || n.rules !== 'we') return null;
  if (n.id === 'assyria' && players <= 16) return 'east';
  if (n.id === 'egypt' && (players === 13 || players === 14)) return 'east';
  return n.ast % 2 === 1 ? 'west' : 'east';
}

/**
 * The seats that earn the A.S.T. bonus among those in the Late Iron Age: one alone, or two from
 * different trade blocks. With any more, nobody does.
 */
function bonusSeats<T extends { nation: string }>(block: BlockId, players: number, late: T[]): T[] {
  if (late.length === 1) return late;
  if (late.length !== 2) return [];
  const [a, b] = late.map((s) => tradeBlock(block, players, s.nation));
  return a && b && a !== b ? late : [];
}

/**
 * Every seat scored, with the A.S.T. bonus applied, highest score first. `playerCount` is the
 * game's PLAYER_COUNTS value, the lowest of its range; more seats than that at the table count.
 */
export function standings(block: BlockId, mode: SharedAstMode, seats: SeatInput[], playerCount: number): Standing[] {
  const scored = seats.map((s) => ({ ...s, rank: 0, score: scoreSeat(block, mode, s.snapshot) }));
  const late = scored.filter((s) => s.score.astPosition >= LATE_IRON_AGE_POSITION);
  for (const { score } of bonusSeats(block, Math.max(playerCount, seats.length), late)) {
    score.soloAstBonus = SOLO_AST_BONUS;
    score.total += SOLO_AST_BONUS;
  }
  scored.sort((a, b) => b.score.total - a.score.total || a.nation.localeCompare(b.nation));
  scored.forEach((s, i) => {
    s.rank = i > 0 && scored[i - 1].score.total === s.score.total ? scored[i - 1].rank : i + 1;
  });
  return scored;
}

/** The rest of a shared game's table, as far as it decides who earns the A.S.T. bonus. */
export interface TableSeats {
  /** This phone's nation. */
  nation: string;
  playerCount: number;
  others: { nation: string; astPosition: number }[];
}

/** What `checkpointScore` needs from a shared game's standings, for the seat this phone holds. */
export function tableSeats(view: { playerCount: number; standings: { seat: number; nation: string; score: SeatScore }[] }, seat: number): TableSeats {
  return {
    nation: view.standings.find((r) => r.seat === seat)?.nation ?? '',
    playerCount: view.playerCount,
    others: view.standings.filter((r) => r.seat !== seat).map((r) => ({ nation: r.nation, astPosition: r.score.astPosition })),
  };
}

/**
 * This phone's score for an end-of-turn checkpoint, as the shared game scores it. Without a shared
 * game, pass no table.
 */
export function checkpointScore(state: GameState, mode: SharedAstMode, astPosition: number, table: TableSeats | null = null): number {
  const me = { id: 'me', name: '', nation: table?.nation ?? '', snapshot: { ...snapshotOf(state), astPosition } };
  const rest = (table?.others ?? []).map((o, i) => ({
    id: String(i),
    name: '',
    nation: o.nation,
    snapshot: { owned: [], cities: 0, astPosition: o.astPosition, buildings: null },
  }));
  return standings(state.block, mode, [me, ...rest], table?.playerCount ?? state.playerCount).find((s) => s.id === 'me')!.score.total;
}

/** One requirement of an age, met or not, with what the player has. */
export interface AgeCheck {
  /** As the A.S.T. prints it, e.g. "3 cities" or "5 VP". */
  label: string;
  ok: boolean;
  have: number;
  /** An Advance that `have` counts as a city. */
  counting?: string;
}

/**
 * The next age to reach after the latest one whose requirements are all met (cities included),
 * with each requirement checked. Null once the Late Iron Age is reached.
 */
export function nextAgeChecks(state: GameState, mode: SharedAstMode): { age: AstAge; checks: AgeCheck[] } | null {
  const rules = rulesFor(state.block);
  const advances = state.owned.map((n) => rules.byName.get(n)).filter((a): a is Advance => !!a);
  const { cities } = state.board;
  const ages = astAges(mode, rules.rules);
  const reached = qualifiedAge(mode, rules.rules, advances, cities);
  const age = ages[ages.indexOf(reached) + 1];
  if (!age) return null;
  return { age, checks: ageChecks(age, advances, cities) };
}

/** An age's requirements, each checked against these Advances and cities. */
function ageChecks(age: AstAge, advances: Advance[], cities: number): AgeCheck[] {
  const parts = age.text.split(', ');
  const counted = eraCities(advances, cities);
  const vp = advances.reduce((t, a) => t + a.vp, 0);
  const cards = advances.filter((a) => a.price >= age.minPrice && a.price <= age.maxPrice).length;
  const checks: AgeCheck[] = [{ label: parts[0], ok: counted >= age.cities, have: counted }];
  if (hasCityAdvance(advances)) checks[0].counting = CITY_ADVANCE;
  for (const label of parts.slice(1)) {
    if (label.endsWith(' VP')) checks.push({ label, ok: vp >= age.vp, have: vp });
    else checks.push({ label, ok: cards >= age.cards, have: cards });
  }
  return checks;
}
