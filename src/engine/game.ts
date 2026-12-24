import type { BlockId, Credits, Era, ExtraCredit } from '../data';
import { BLOCKS, buildingById, buildingIn, COLORS, ERAS, playerCountRange, rulesFor, seatGame } from '../data';
import { buildingsOn, CITY_LIMIT, cityCost, citySupport, freePickMatches, tokenCount } from './selectors';
import { reviewSpend, suggestSpend, type Spend } from './spend';

export type FilterId = 'unowned' | 'affordable' | 'almostAffordable' | 'goal' | 'owned' | 'all';
export type SortId = 'alpha' | 'cost' | 'vp' | 'economy' | 'discount' | 'color' | 'chains';
export type AstMode = 'off' | 'basic' | 'expert';
/** A free advance being taken: Anatomy's cheap science, or Primal Philosophy's 1-VP advance. */
export type FreePick = 'cheapScience' | 'oneVP';

/** What the player can spend on Advances: commodity cards in hand and treasury tokens. */
export interface Funding {
  /** Commodity id -> number of cards held. */
  hand: Record<string, number>;
  /** Commodities kept for next turn: not counted in funds and not turned in when buying. */
  held: string[];
  treasury: number;
}

/**
 * The Far East's Cultural Heritage card, held by each player in 3 and 4 player games from the
 * start. It counts as one missing card of an incomplete set when buying Advances, then is discarded.
 */
export interface Heritage {
  /** The game uses Cultural Heritage: the Far East always does, The West and The East by choice. */
  enabled: boolean;
  /** You still hold the card. */
  has: boolean;
  /** It is part of this turn's purchase. */
  use: boolean;
}

/**
 * Cultural Heritage is only for 3 and 4 player games. The Far East (either box) always has it; The West and
 * The East offer it as an optional module.
 */
export function heritageOffer(block: BlockId, playerCount: number): 'always' | 'optional' | null {
  if (playerCount !== 3 && playerCount !== 4) return null;
  if (BLOCKS[block].rules === 'fe') return 'always';
  return block === 'west' || block === 'east' ? 'optional' : null;
}

/** The Special Buildings expansion. Buildings are named by their civilization's id. */
export interface BuildingsState {
  enabled: boolean;
  /** Your civilization: controlling its historic building is worth 2 more VP. */
  civ: string | null;
  /** Your succession marker's era on the A.S.T., which sets what a building costs. */
  era: Era;
  /** The building in your own region. You own it whether or not you control it. */
  owned: string | null;
  /** Buildings you control (a city or token majority in their area), including your own if you do. */
  controlled: string[];
  /** A Special Building is in this turn's purchase. Which one is chosen once it is bought. */
  considering: boolean;
  /** The Special Building is on your goal. */
  goal: boolean;
  /** Controlled buildings to sacrifice as commodity cards when buying. */
  sacrificing: string[];
}

/** A pending choice of extra credits, or the face credits waiting to be added after those choices. */
export type QueueItem =
  | { kind: 'choice'; source: string; amount: ExtraCredit; cancelable: boolean }
  | { kind: 'building' }
  | { kind: 'face'; credits: Credits };

export interface ViewSettings {
  filter: FilterId;
  sort: SortId;
  ast: AstMode;
  calamities: { minor: boolean; major: boolean; unowned: boolean };
}

export interface GameState {
  schema: 1;
  block: BlockId;
  /**
   * Number of players: a PLAYER_COUNTS value, where 7 stands for 7–8, 10 for 10–11, 13 for
   * 13–14 and 15 for 15–18, or in Mega Empires any count in its range (a shared game has the
   * exact one). Games saved before those bands used 7 for 7–11 and 13 for 13+.
   * 0 is a legacy "other" from games saved before any of those choices existed.
   */
  playerCount: number;
  owned: string[];
  credits: Credits;
  /**
   * What each card's credit choices added, net, by card name: its free credits when bought, and
   * the tokens a special ability gained or exchanged since. Sent to Mega Games with the Advances.
   */
  creditPicks: Record<string, Credits>;
  funding: Funding;
  heritage: Heritage;
  considering: string[];
  /** Advances the player plans to buy over the game, in the order they were added. */
  goal: string[];
  view: ViewSettings;
  freePick: FreePick | null;
  queue: QueueItem[];
  /**
   * `tokens` is always the count on the map. `tokensAsReserve` only changes how it is
   * entered: as the number left in reserve out of the 55-token pool. `astPosition` is the
   * space your succession marker is on, from 1 (the start) up.
   */
  board: { cities: number; tokens: number; tokensAsReserve: boolean; astPosition: number; boats: number };
  buildings: BuildingsState;
  /** Calamities drawn this turn, waiting to be resolved (by name). */
  calamities: string[];
  /** This phone's turn, from 1. Each phone moves on its own turn with its end-of-turn checkpoint. */
  turn: number;
  /** The turn each board value was last set on. A value set before the current turn may be out of date. */
  setOn: SetOn;
  /** Checkpoints recorded on this phone, oldest turn first, at most one per turn and phase. */
  turns: TurnCheckpoint[];
  /** Tax collected, and on which turn: offered again on a later turn. */
  taxed: { turn: number; amount: number } | null;
  /** Tokens added to the map in Population Expansion, and on which turn. */
  expanded: { turn: number; added: number } | null;
  /** The census (population on the map after Population Expansion), and on which turn. */
  census: { turn: number; count: number } | null;
  /** Cities built this turn, and the tokens they took from the map and from treasury. */
  built: { turn: number; sites: number; wilderness: number; tokens: number; treasury: number } | null;
  /** Cities reduced for lack of support this turn, and the tokens they left on the map. */
  reduced: { turn: number; cities: number; tokens: number } | null;
  /** Boats built this turn, one entry for each and how it was paid. */
  boatBuild: { turn: number; paid: BoatPay[] } | null;
  /** Upkeep for the boats from earlier turns, one entry for each: how it was settled, or null. */
  boatUpkeep: { turn: number; carried: number; paid: (BoatUpkeep | null)[] } | null;
  /**
   * In a shared game, this turn ended and waiting for the rest of the table: the marker's space
   * and score to record when the turn moves on. Undone until then.
   */
  ended: { turn: number; astPosition: number; score: number; at: string } | null;
  /** The host moved the table on past this turn without waiting for every player. */
  movedOn: number | null;
}

/** The turn cities, map tokens and treasury were last set on. */
export interface SetOn {
  cities: number;
  tokens: number;
  treasury: number;
}

/**
 * A point in the sequence of play where the board is recorded: after tax, after the census, after
 * City Construction and support, and at the A.S.T. alteration that ends the turn.
 */
export type TurnPhase = 'tax' | 'census' | 'cities' | 'ast';
const TURN_PHASES: readonly string[] = ['tax', 'census', 'cities', 'ast'];

/** The board and score as they stood at a checkpoint. */
export interface TurnCheckpoint {
  turn: number;
  phase: TurnPhase;
  cities: number;
  /** Population tokens on the map. */
  population: number;
  treasury: number;
  astPos: number;
  score: number;
  /** When it was recorded, as an ISO 8601 time. */
  at: string;
}

/** Population tokens each player has in all. */
export const TOKEN_POOL = 55;

/**
 * Every player count a game can be saved with, across all games (each game offers its own
 * choices in BLOCKS). Ranges are grouped by the trade card deck they use (3–8, 9, 10–11,
 * 12–14, 15–18), with 3–6 and 12 on their own for starting credits; the value is the
 * lowest count in the range.
 */
/** Player counts older saved games may hold, from before each game had its own choices. */
export const PLAYER_COUNTS = [
  { value: 3, label: '3' },
  { value: 4, label: '4' },
  { value: 5, label: '5' },
  { value: 6, label: '6' },
  { value: 7, label: '7–8' },
  { value: 9, label: '9' },
  { value: 10, label: '10–11' },
  { value: 12, label: '12' },
  { value: 13, label: '13–14' },
  { value: 15, label: '15–18' },
] as const;

/** How a game's player count reads, using that game's own ranges (The Far East's 9 is 9–11). */
export function playerCountLabel(block: BlockId, playerCount: number): string {
  const label = (list: readonly { value: number; label: string }[]) => list.find((p) => p.value === playerCount)?.label;
  const range = playerCountRange(block, playerCount);
  return playerCount >= range.value && playerCount <= range.max ? range.label : (label(PLAYER_COUNTS) ?? String(playerCount));
}

/** How a shared game's player count reads: exact in Mega Empires, where the host gave the number. */
export function tableCountLabel(block: BlockId, playerCount: number): string {
  return BLOCKS[block].combination ? String(playerCount) : playerCountLabel(block, playerCount);
}

export function zeroCredits(): Credits {
  return { blue: 0, green: 0, orange: 0, red: 0, yellow: 0 };
}

export function emptyFunding(): Funding {
  return { hand: {}, held: [], treasury: 0 };
}

/** Funding from a saved game; games saved before the commodity hand keep only their treasury. */
/** Saved credit picks, keeping whole numbers for known colours; a game saved before them has none. */
export function loadCreditPicks(saved: unknown): Record<string, Credits> {
  if (!saved || typeof saved !== 'object' || Array.isArray(saved)) return {};
  const out: Record<string, Credits> = {};
  for (const [name, raw] of Object.entries(saved as Record<string, unknown>)) {
    if (!raw || typeof raw !== 'object') continue;
    const d = zeroCredits();
    for (const c of COLORS) {
      const v = (raw as Record<string, unknown>)[c];
      if (typeof v === 'number' && Number.isInteger(v)) d[c] = v;
    }
    out[name] = d;
  }
  return out;
}

export function loadFunding(saved: unknown): Funding {
  const f = (saved ?? {}) as Partial<Funding>;
  const treasury = typeof f.treasury === 'number' ? f.treasury : 0;
  if (!f.hand || typeof f.hand !== 'object' || !Array.isArray(f.held)) return { ...emptyFunding(), treasury };
  return { hand: { ...f.hand }, held: f.held.filter((id) => (f.hand![id] ?? 0) > 0), treasury };
}

/** Cultural Heritage from a saved game; games saved before it are treated as having already used it. */
export function loadHeritage(saved: unknown): Heritage {
  const h = (saved ?? {}) as Partial<Heritage>;
  const has = h.has === true;
  return { enabled: has || h.enabled === true, has, use: has && h.use === true };
}

export function newBuildings(enabled = false): BuildingsState {
  return { enabled, civ: null, era: 'eba', owned: null, controlled: [], considering: false, goal: false, sacrificing: [] };
}

/** An era from a saved game, which before the five eras were chosen kept only the three price bands. */
function loadEra(saved: unknown, fallback: Era): Era {
  if (saved === 'bronze') return 'eba';
  if (saved === 'lateBronze') return 'lba';
  if (saved === 'iron') return 'eia';
  return ERAS.some((e) => e.id === saved) ? (saved as Era) : fallback;
}

/** Special buildings from a saved game, dropping anything unknown; games saved before them start with the expansion off. */
export function loadBuildings(saved: unknown, block: BlockId, playerCount = 0): BuildingsState {
  const fresh = newBuildings();
  const b = (saved ?? {}) as Partial<BuildingsState>;
  const known = (id: unknown): id is string => !!buildingIn(block, id, playerCount);
  const list = (ids: unknown) => (Array.isArray(ids) ? [...new Set(ids.filter(known))] : []);
  const controlled = list(b.controlled);
  const owned = known(b.owned) ? b.owned : null;
  return {
    enabled: b.enabled === true,
    civ: known(b.civ) ? b.civ : null,
    era: loadEra(b.era, fresh.era),
    owned,
    controlled,
    considering: b.considering === true && !owned,
    goal: b.goal === true,
    sacrificing: list(b.sacrificing).filter((id) => controlled.includes(id)),
  };
}

/** View settings from a saved game, dropping the Goal tab's old idea themes (`strategy`, or `goal` before that). */
export function loadView(saved: unknown, fresh: ViewSettings): ViewSettings {
  const { goal: _goal, strategy: _strategy, ...v } = (saved ?? {}) as Partial<ViewSettings> & { goal?: unknown; strategy?: unknown };
  return { ...fresh, ...v };
}

/** Calamities drawn in a saved game, keeping only this block's. */
export function loadCalamities(saved: unknown, block: BlockId): string[] {
  if (!Array.isArray(saved)) return [];
  const names = new Set(rulesFor(block).calamities.map((c) => c.name));
  return [...new Set(saved.filter((n): n is string => typeof n === 'string' && names.has(n)))];
}

/** The goal list from a saved game, keeping only Advances in this block. */
export function loadGoal(saved: unknown, block: BlockId): string[] {
  if (!Array.isArray(saved)) return [];
  const rules = rulesFor(block);
  return [...new Set(saved.filter((n): n is string => typeof n === 'string' && rules.byName.has(n)))];
}

/** Turns run from 1 up to this, the most Mega Games accepts. */
/** Boats a player can have on the map. */
export const MAX_BOATS = 4;
/** Boats that can be built in one turn, so building and destroying boats can't burn treasury. */
export const BOATS_PER_TURN = 4;
/** A boat costs 2 tokens: both from population, one of each, or both from treasury. */
export type BoatPay = 'pop' | 'split' | 'treasury';
/** Keeping a boat costs 1 population or 1 treasury a turn, or it's destroyed. */
export type BoatUpkeep = 'pop' | 'treasury' | 'destroy';

/** What building a boat takes from the population on the map and from treasury. */
export function boatCost(pay: BoatPay): { map: number; treasury: number } {
  return pay === 'pop' ? { map: 2, treasury: 0 } : pay === 'split' ? { map: 1, treasury: 1 } : { map: 0, treasury: 2 };
}
export const MAX_TURN = 60;

const turnNumber = (v: unknown, fallback: number) =>
  typeof v === 'number' && Number.isFinite(v) ? Math.max(1, Math.min(MAX_TURN, Math.round(v))) : fallback;

/**
 * Turn tracking from a saved game. Games saved before it start on turn 1 with every value set on
 * turn 1; a value can't have been set after the current turn.
 */
export function loadTurns(saved: {
  turn?: unknown;
  setOn?: unknown;
  turns?: unknown;
  taxed?: unknown;
  expanded?: unknown;
  census?: unknown;
  built?: unknown;
  reduced?: unknown;
  boatBuild?: unknown;
  boatUpkeep?: unknown;
  ended?: unknown;
  movedOn?: unknown;
}): Pick<GameState, 'turn' | 'setOn' | 'turns' | 'taxed' | 'expanded' | 'census' | 'built' | 'reduced' | 'boatBuild' | 'boatUpkeep' | 'ended' | 'movedOn'> {
  const turn = turnNumber(saved.turn, 1);
  const on = (saved.setOn ?? {}) as Partial<Record<keyof SetOn, unknown>>;
  const setOn: SetOn = {
    cities: Math.min(turn, turnNumber(on.cities, 1)),
    tokens: Math.min(turn, turnNumber(on.tokens, 1)),
    treasury: Math.min(turn, turnNumber(on.treasury, 1)),
  };
  const num = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : null);
  const turns: TurnCheckpoint[] = [];
  for (const raw of Array.isArray(saved.turns) ? saved.turns : []) {
    const c = (raw ?? {}) as Record<string, unknown>;
    const values = [c.turn, c.cities, c.population, c.treasury, c.astPos, c.score].map(num);
    if (!TURN_PHASES.includes(c.phase as string) || typeof c.at !== 'string' || values.some((v) => v === null)) continue;
    const [t, cities, population, treasury, astPos, score] = values as number[];
    turns.push({ turn: turnNumber(t, 1), phase: c.phase as TurnPhase, cities, population, treasury, astPos, score, at: c.at });
  }
  // Tax and census belong to a turn; one saved on a later turn than the game's is dropped.
  const onTurn = <K extends string>(raw: unknown, key: K) => {
    const o = (raw ?? {}) as Record<string, unknown>;
    const t = num(o.turn);
    const n = num(o[key]);
    return t !== null && n !== null && n >= 0 && t >= 1 && t <= turn ? { turn: Math.round(t), n: Math.round(n) } : null;
  };
  const taxed = onTurn(saved.taxed, 'amount');
  const expanded = onTurn(saved.expanded, 'added');
  const census = onTurn(saved.census, 'count');
  // A turn ended on this phone only waits while the phone is still on it.
  const e = (saved.ended ?? {}) as Record<string, unknown>;
  const endedValues = [e.turn, e.astPosition, e.score].map(num);
  const ended =
    endedValues.every((v) => v !== null) && endedValues[0] === turn && typeof e.at === 'string'
      ? { turn, astPosition: Math.max(1, Math.round(endedValues[1]!)), score: endedValues[2]!, at: e.at }
      : null;
  const moved = num(saved.movedOn);
  const b = (saved.built ?? {}) as Record<string, unknown>;
  const builtValues = [b.turn, b.sites, b.wilderness, b.tokens, b.treasury].map(num);
  const built =
    builtValues.every((v) => v !== null && v >= 0) && builtValues[0]! >= 1 && builtValues[0]! <= turn
      ? (() => {
          const [t, sites, wilderness, tokens, treasury] = builtValues.map((v) => Math.round(v!));
          return { turn: t, sites, wilderness, tokens, treasury };
        })()
      : null;
  const r = (saved.reduced ?? {}) as Record<string, unknown>;
  const rt = num(r.turn), rc = num(r.cities), rk = num(r.tokens);
  const reduced =
    rt !== null && rt >= 1 && rt <= turn && rc !== null && rc >= 1 && rk !== null && rk >= 0
      ? { turn: Math.round(rt), cities: Math.round(rc), tokens: Math.round(rk) }
      : null;
  const bb = (saved.boatBuild ?? {}) as Record<string, unknown>;
  const bbTurn = num(bb.turn);
  const buildPaid = (Array.isArray(bb.paid) ? bb.paid : []).filter((x): x is BoatPay => x === 'pop' || x === 'split' || x === 'treasury').slice(0, BOATS_PER_TURN);
  const boatBuild = bbTurn !== null && bbTurn >= 1 && bbTurn <= turn && buildPaid.length > 0 ? { turn: Math.round(bbTurn), paid: buildPaid } : null;
  const bu = (saved.boatUpkeep ?? {}) as Record<string, unknown>;
  const buTurn = num(bu.turn);
  const buCarried = num(bu.carried);
  const upkeepPaid = (Array.isArray(bu.paid) ? bu.paid : []).map((x) => (x === 'pop' || x === 'treasury' || x === 'destroy' ? x : null));
  const boatUpkeep =
    buTurn !== null && buTurn >= 1 && buTurn <= turn && buCarried !== null && buCarried >= 1 && buCarried <= MAX_BOATS && upkeepPaid.length === buCarried
      ? { turn: Math.round(buTurn), carried: Math.round(buCarried), paid: upkeepPaid }
      : null;
  return {
    turn,
    setOn,
    turns: keepLatest(turns),
    taxed: taxed && { turn: taxed.turn, amount: taxed.n },
    expanded: expanded && { turn: expanded.turn, added: Math.min(TOKEN_POOL, expanded.n) },
    census: census && { turn: census.turn, count: Math.min(TOKEN_POOL, census.n) },
    built,
    reduced,
    boatBuild,
    boatUpkeep,
    ended,
    movedOn: moved !== null && moved >= 1 ? Math.min(turn, Math.round(moved)) : null,
  };
}

/** One checkpoint per turn and phase (the last one recorded), oldest turn first. */
function keepLatest(turns: TurnCheckpoint[]): TurnCheckpoint[] {
  const byKey = new Map<string, TurnCheckpoint>();
  for (const c of turns) {
    const key = `${c.turn}:${c.phase}`;
    byKey.delete(key);
    byKey.set(key, c);
  }
  return [...byKey.values()].sort((a, b) => a.turn - b.turn);
}

/** Marks the board values that differ between two states as set on the current turn. */
function markSet(before: GameState, after: GameState): GameState {
  const changed = {
    cities: before.board.cities !== after.board.cities,
    tokens: before.board.tokens !== after.board.tokens,
    treasury: before.funding.treasury !== after.funding.treasury,
  };
  if (!changed.cities && !changed.tokens && !changed.treasury) return after;
  const setOn = { ...after.setOn };
  for (const k of Object.keys(changed) as (keyof SetOn)[]) if (changed[k]) setOn[k] = after.turn;
  return { ...after, setOn };
}

/** Board values last set before the current turn: a reminder to check them, nothing more. */
export function staleValues(state: GameState): Record<keyof SetOn, boolean> {
  const { turn, setOn } = state;
  return { cities: setOn.cities < turn, tokens: setOn.tokens < turn, treasury: setOn.treasury < turn };
}

/**
 * The end-of-turn checkpoint: the succession marker moves to `astPosition`, the board as it stands
 * is recorded with `score` (worked out by the caller, who knows the shared game), every board
 * value counts as confirmed this turn, and the next turn starts.
 */
function endTurn(state: GameState, astPosition: number, score: number, at: string): GameState {
  const astPos = Math.max(1, Math.round(astPosition));
  const checkpoint: TurnCheckpoint = {
    turn: state.turn,
    phase: 'ast',
    cities: state.board.cities,
    population: state.board.tokens,
    treasury: state.funding.treasury,
    astPos,
    score,
    at,
  };
  return {
    ...state,
    board: { ...state.board, astPosition: astPos },
    setOn: { cities: state.turn, tokens: state.turn, treasury: state.turn },
    turns: keepLatest([...state.turns, checkpoint]),
    turn: Math.min(MAX_TURN, state.turn + 1),
    ended: null,
  };
}

export function startingCredits(playerCount: number): number {
  if (playerCount === 4 || playerCount === 6 || playerCount === 12) return 5;
  if (playerCount === 3 || playerCount === 5) return 10;
  return 0;
}

function startingHeritage(block: BlockId, playerCount: number, chosen: boolean): Heritage {
  const offer = heritageOffer(block, playerCount);
  const has = offer === 'always' || (offer === 'optional' && chosen);
  return { enabled: has, has, use: false };
}

/**
 * The same game with the other side's cards, for a nation that buys them. The Advances and calamities
 * are different ones, so those held, planned or drawn go, and credits are back to the starting ones.
 * The board, treasury, trade cards, buildings and turn are the same on both sides and stay.
 */
function switchCards(state: GameState, block: BlockId): GameState {
  const c = startingCredits(state.playerCount);
  return {
    ...state,
    block,
    owned: [],
    credits: { blue: c, green: c, orange: c, red: c, yellow: c },
    creditPicks: {},
    considering: [],
    goal: [],
    freePick: null,
    queue: state.queue.filter((q) => q.kind === 'building'),
    calamities: loadCalamities(state.calamities, block),
  };
}

/** Whether playing as this nation swaps the cards and so drops Advances held or planned. */
export function losesAdvances(state: GameState, civ: string): boolean {
  const nation = buildingById(civ);
  if (!nation || seatGame(state.block, state.playerCount, nation.civ) === state.block) return false;
  return state.owned.length + state.considering.length + state.goal.length > 0;
}

export function newGame(block: BlockId, playerCount: number, buildings = false, heritage = false): GameState {
  const c = startingCredits(playerCount);
  return {
    schema: 1,
    block,
    playerCount,
    owned: [],
    credits: { blue: c, green: c, orange: c, red: c, yellow: c },
    creditPicks: {},
    funding: emptyFunding(),
    heritage: startingHeritage(block, playerCount, heritage),
    considering: [],
    goal: [],
    view: {
      filter: 'unowned',
      sort: 'cost',
      ast: 'off',
      calamities: { minor: false, major: true, unowned: false },
    },
    freePick: null,
    queue: [],
    board: { cities: 0, tokens: 1, tokensAsReserve: false, astPosition: 1, boats: 0 },
    buildings: newBuildings(buildings),
    calamities: [],
    turn: 1,
    setOn: { cities: 1, tokens: 1, treasury: 1 },
    turns: [],
    taxed: null,
    expanded: null,
    census: null,
    built: null,
    reduced: null,
    boatBuild: null,
    boatUpkeep: null,
    ended: null,
    movedOn: null,
  };
}

export type Action =
  | { type: 'toggleConsider'; name: string }
  | { type: 'clearConsider' }
  /** Without `spend`, the suggested payment is made. */
  /** `force` buys without enough funds: nothing is turned in, so the player fixes their counts afterwards. */
  | { type: 'buy'; spend?: Spend; force?: boolean }
  | { type: 'toggleGoal'; name: string }
  | { type: 'clearGoal' }
  | { type: 'skipFreePick' }
  | { type: 'setView'; view: Partial<ViewSettings> }
  | { type: 'setCommodity'; id: string; count: number }
  | { type: 'toggleHeld'; id: string }
  | { type: 'setTreasury'; treasury: number }
  | { type: 'toggleHeritage' }
  | { type: 'setHeritageModule'; enabled: boolean }
  | { type: 'clearHand' }
  | { type: 'resolveChoice'; delta: Credits }
  | { type: 'cancelChoice' }
  | { type: 'activateSpecial'; activation: 'gain10' | '10for10' | 'oneVPAdvance'; source: string }
  | { type: 'setBoard'; board: Partial<GameState['board']> }
  | { type: 'setBuildings'; buildings: Partial<Pick<BuildingsState, 'enabled' | 'civ' | 'era'>> }
  /**
   * Plays as this nation, by building id. In a game with two sets of Advances, a nation of the other
   * side also swaps the cards (`switchCards`).
   */
  | { type: 'setNation'; civ: string }
  | { type: 'toggleSpecialBuilding' }
  | { type: 'toggleBuildingGoal' }
  | { type: 'chooseBuilding'; id: string }
  | { type: 'setOwnedBuilding'; id: string }
  | { type: 'toggleControl'; id: string }
  | { type: 'toggleSacrifice'; id: string }
  | { type: 'sacrificeBuilding'; id: string }
  | { type: 'toggleCalamity'; name: string }
  | { type: 'clearCalamities' }
  /** `score` is the total after the move, as the shared game (or the same formula alone) scores it; `at` is an ISO time. */
  /** Records the A.S.T. checkpoint and starts the next turn; with `turn`, only if still on that turn. */
  | { type: 'endTurn'; astPosition: number; score: number; at: string; turn?: number }
  /** Corrects the turn number; nothing is recorded. */
  | { type: 'setTurn'; turn: number }
  /** Tax Collection: `amount` tokens from stock to treasury, once per turn. */
  | { type: 'collectTax'; amount: number }
  /** Takes back this turn's tax. */
  | { type: 'undoTax' }
  /** In a shared game: this turn is over for this player, waiting for the rest of the table. */
  | { type: 'markEnded'; astPosition: number; score: number; at: string }
  /** Takes back ending this turn, while the table is still waiting. */
  | { type: 'undoEnded' }
  /** The host moves the table on past `turn` without waiting for everyone. */
  | { type: 'moveTableOn'; turn: number }
  /** City Construction: cities on sites and in the wilderness, `fromTreasury` of their tokens paid from treasury. */
  | { type: 'buildCities'; sites: number; wilderness: number; fromTreasury: number }
  /** Takes back this turn's cities. */
  | { type: 'undoBuild' }
  /**
   * Records this turn's board after tax, the census or city construction. `score` works the score
   * out from the board as it is by then, since the caller knows the shared game.
   */
  | { type: 'recordPhase'; phase: 'tax' | 'census' | 'cities'; at: string; score: (state: GameState) => number }
  /** City support: one city becomes `tokens` population from stock (up to its area's limit). */
  | { type: 'reduceCity'; tokens: number }
  /** Puts back the cities reduced this turn. */
  | { type: 'undoReduce' }
  /** Population Expansion: `added` tokens from stock onto the map, once per turn. */
  | { type: 'expand'; added: number }
  /** Takes back this turn's expansion. */
  | { type: 'undoExpand' }
  /** Builds one boat, paid from population, from treasury, or half and half. */
  | { type: 'buildBoat'; pay: BoatPay }
  /** Takes back the `index`th boat built this turn. */
  | { type: 'undoBoatBuild'; index: number }
  /** Settles upkeep for the `index`th boat from an earlier turn. */
  | { type: 'maintainBoat'; index: number; how: BoatUpkeep }
  | { type: 'undoBoatMaintain'; index: number };

function addCredits(a: Credits, b: Partial<Credits>): Credits {
  const out = { ...a };
  for (const c of COLORS) out[c] += b[c] ?? 0;
  return out;
}

/** Apply any face credits at the front of the queue; stop at the first choice the player must make. */
function drainQueue(state: GameState): GameState {
  let { credits, queue } = state;
  while (queue.length && queue[0].kind === 'face') {
    credits = addCredits(credits, queue[0].credits);
    queue = queue.slice(1);
  }
  return { ...state, credits, queue };
}

export function isBarred(state: GameState, name: string): boolean {
  const a = rulesFor(state.block).byName.get(name);
  return !!a?.warningTFA && COLORS.every((c) => state.credits[c] < 10);
}

function buy(state: GameState, chosen?: Spend, force = false): GameState {
  const rules = rulesFor(state.block);
  const purchases = state.considering.map((n) => rules.byName.get(n)!).filter(Boolean);
  const on = buildingsOn(state);
  const building = on && state.buildings.considering;
  if (purchases.length === 0 && !building) return state;

  // A free pick costs nothing and leaves your hand alone. Otherwise the payment has to cover the
  // cost and leave no more cards than the hand limit.
  let spend = state.freePick ? { cards: {}, treasury: 0 } : (chosen ?? suggestSpend(state));
  let paid = state.freePick ? null : reviewSpend(state, spend);
  if (paid && !paid.ok) {
    if (!force) return state;
    spend = { cards: {}, treasury: 0 };
    paid = null;
  }

  const owned = [...state.owned, ...purchases.map((a) => a.name)];
  const face = purchases.reduce((acc, a) => addCredits(acc, a.credits), zeroCredits());

  // The Four Arts must be resolved first: it needs 10 credits in a color before new credits arrive.
  const choices: QueueItem[] = purchases
    .filter((a) => a.extraCredit !== undefined)
    .sort((a, b) => Number(!!b.warningTFA) - Number(!!a.warningTFA))
    .map((a) => ({ kind: 'choice', source: a.name, amount: a.extraCredit!, cancelable: false }));

  let freePick: FreePick | null = null;
  if (purchases.some((a) => a.name === 'Anatomy' && rules.rules === 'we')) {
    const available = rules.advances.some((a) => !owned.includes(a.name) && freePickMatches(a, 'cheapScience'));
    if (available) freePick = 'cheapScience';
  }

  // Turn in only what the payment names; everything else stays in hand.
  const treasury = state.funding.treasury - spend.treasury;
  // Cultural Heritage is discarded only when it added to a set.
  const heritage = paid?.heritage ? { ...state.heritage, has: false, use: false } : state.heritage;
  const hand = Object.fromEntries(
    Object.entries(state.funding.hand)
      .map(([id, n]) => [id, n - (spend.cards[id] ?? 0)] as const)
      .filter(([, n]) => n > 0),
  );
  const held = state.freePick ? state.funding.held : [];

  const filter = state.view.filter === 'affordable' || state.view.filter === 'almostAffordable' ? 'unowned' : state.view.filter;

  // Sacrificed buildings leave the board; a new one is owned and, standing by your city, controlled.
  let buildings = state.buildings;
  if (on && paid) {
    const gone = paid.buildings;
    const controlled = buildings.controlled.filter((id) => !gone.includes(id));
    const owned = buildings.owned && gone.includes(buildings.owned) ? null : buildings.owned;
    buildings = { ...buildings, owned, controlled, considering: false, sacrificing: [] };
  }

  return drainQueue({
    ...state,
    buildings,
    heritage,
    owned,
    considering: [],
    funding: { hand, held, treasury },
    freePick,
    queue: [...state.queue, ...choices, ...(building ? [{ kind: 'building' as const }] : []), { kind: 'face', credits: face }],
    view: { ...state.view, filter },
  });
}

export function reducer(state: GameState, action: Action): GameState {
  // Cities, map tokens and treasury remember the turn they were last changed on, however they change.
  return markSet(state, apply(state, action));
}

/** The board before this turn's cities were built: their tokens back on the map and in treasury. */
function unbuild(state: GameState): GameState {
  const b = state.built;
  if (!b || b.turn !== state.turn) return state;
  return {
    ...state,
    board: { ...state.board, cities: Math.max(0, state.board.cities - b.sites - b.wilderness), tokens: state.board.tokens + b.tokens },
    funding: { ...state.funding, treasury: state.funding.treasury + b.treasury },
    built: null,
  };
}

function apply(state: GameState, action: Action): GameState {
  switch (action.type) {
    case 'endTurn':
      if (action.turn !== undefined && action.turn !== state.turn) return state;
      return endTurn(state, action.astPosition, action.score, action.at);
    case 'collectTax': {
      // Tax comes from stock, so it can't be more than stock holds; a second collection replaces the first.
      const back = state.taxed?.turn === state.turn ? state.taxed.amount : 0;
      const treasury = state.funding.treasury - back;
      const stock = Math.max(0, TOKEN_POOL - state.board.tokens - treasury);
      const amount = Math.max(0, Math.min(stock, Math.round(action.amount)));
      return {
        ...state,
        funding: { ...state.funding, treasury: treasury + amount },
        taxed: { turn: state.turn, amount },
        setOn: { ...state.setOn, treasury: state.turn },
      };
    }
    case 'undoTax': {
      if (state.taxed?.turn !== state.turn) return state;
      return { ...state, funding: { ...state.funding, treasury: Math.max(0, state.funding.treasury - state.taxed.amount) }, taxed: null };
    }
    case 'markEnded':
      return { ...state, ended: { turn: state.turn, astPosition: Math.max(1, Math.round(action.astPosition)), score: action.score, at: action.at } };
    case 'undoEnded':
      return state.ended ? { ...state, ended: null } : state;
    case 'moveTableOn':
      return { ...state, movedOn: Math.max(state.movedOn ?? 0, Math.min(state.turn, Math.round(action.turn))) };
    case 'buildCities': {
      // A second build replaces the first: start from the board as it was before it.
      const base = unbuild(state);
      const sites = Math.max(0, Math.round(action.sites));
      const wilderness = Math.max(0, Math.round(action.wilderness));
      const count = sites + wilderness;
      if (count === 0) return base;
      if (base.board.cities + count > CITY_LIMIT) return state;
      const cost = cityCost(base, sites, wilderness);
      const treasury = Math.max(0, Math.min(Math.round(action.fromTreasury), cost.maxFromTreasury, base.funding.treasury));
      const tokens = cost.total - treasury;
      if (tokens > base.board.tokens) return state;
      return {
        ...base,
        board: { ...base.board, cities: base.board.cities + count, tokens: base.board.tokens - tokens },
        funding: { ...base.funding, treasury: base.funding.treasury - treasury },
        built: { turn: state.turn, sites, wilderness, tokens, treasury },
        setOn: { cities: state.turn, tokens: state.turn, treasury: treasury > 0 ? state.turn : state.setOn.treasury },
      };
    }
    case 'undoBuild':
      return unbuild(state);
    case 'recordPhase': {
      const checkpoint: TurnCheckpoint = {
        turn: state.turn,
        phase: action.phase,
        cities: state.board.cities,
        population: state.board.tokens,
        treasury: state.funding.treasury,
        astPos: Math.max(1, Math.round(state.board.astPosition)),
        score: action.score(state),
        at: action.at,
      };
      return { ...state, turns: keepLatest([...state.turns, checkpoint]) };
    }
    case 'reduceCity': {
      if (state.board.cities < 1 || citySupport(state).short === 0) return state;
      const tokens = Math.max(0, Math.min(Math.round(action.tokens), tokenCount(state).stock));
      const before = state.reduced?.turn === state.turn ? state.reduced : { cities: 0, tokens: 0 };
      return {
        ...state,
        board: { ...state.board, cities: state.board.cities - 1, tokens: state.board.tokens + tokens },
        reduced: { turn: state.turn, cities: before.cities + 1, tokens: before.tokens + tokens },
        setOn: { ...state.setOn, cities: state.turn, tokens: state.turn },
      };
    }
    case 'undoReduce': {
      const r = state.reduced;
      if (!r || r.turn !== state.turn) return state;
      return {
        ...state,
        board: { ...state.board, cities: Math.min(CITY_LIMIT, state.board.cities + r.cities), tokens: Math.max(0, state.board.tokens - r.tokens) },
        reduced: null,
      };
    }
    case 'buildBoat': {
      // One boat at a time, paid for as chosen. No more than 4 boats in all, or built in a turn.
      const record = state.boatBuild?.turn === state.turn ? state.boatBuild : { turn: state.turn, paid: [] as BoatPay[] };
      if (record.paid.length >= BOATS_PER_TURN || state.board.boats >= MAX_BOATS) return state;
      const cost = boatCost(action.pay);
      if (cost.map > state.board.tokens || cost.treasury > state.funding.treasury) return state;
      return {
        ...state,
        board: { ...state.board, boats: state.board.boats + 1, tokens: state.board.tokens - cost.map },
        funding: { ...state.funding, treasury: state.funding.treasury - cost.treasury },
        boatBuild: { turn: state.turn, paid: [...record.paid, action.pay] },
        setOn: { ...state.setOn, tokens: cost.map > 0 ? state.turn : state.setOn.tokens, treasury: cost.treasury > 0 ? state.turn : state.setOn.treasury },
      };
    }
    case 'undoBoatBuild': {
      const record = state.boatBuild;
      const pay = record?.turn === state.turn ? record.paid[action.index] : undefined;
      if (!record || !pay) return state;
      const cost = boatCost(pay);
      const paid = record.paid.filter((_, i) => i !== action.index);
      return {
        ...state,
        board: { ...state.board, boats: Math.max(0, state.board.boats - 1), tokens: state.board.tokens + cost.map },
        funding: { ...state.funding, treasury: state.funding.treasury + cost.treasury },
        boatBuild: paid.length ? { turn: state.turn, paid } : null,
      };
    }
    case 'maintainBoat': {
      // Each boat from an earlier turn is kept for 1 population or 1 treasury, or destroyed.
      const built = state.boatBuild?.turn === state.turn ? state.boatBuild.paid.length : 0;
      const record =
        state.boatUpkeep?.turn === state.turn
          ? state.boatUpkeep
          : { turn: state.turn, carried: Math.max(0, state.board.boats - built), paid: [] as (BoatUpkeep | null)[] };
      const paid = record.paid.length === record.carried ? record.paid : Array.from({ length: record.carried }, () => null as BoatUpkeep | null);
      if (action.index < 0 || action.index >= record.carried || paid[action.index] !== null) return state;
      const map = action.how === 'pop' ? 1 : 0;
      const treasury = action.how === 'treasury' ? 1 : 0;
      if (map > state.board.tokens || treasury > state.funding.treasury) return state;
      const next = paid.map((p, i) => (i === action.index ? action.how : p));
      return {
        ...state,
        board: {
          ...state.board,
          boats: action.how === 'destroy' ? Math.max(0, state.board.boats - 1) : state.board.boats,
          tokens: state.board.tokens - map,
        },
        funding: { ...state.funding, treasury: state.funding.treasury - treasury },
        boatUpkeep: { turn: state.turn, carried: record.carried, paid: next },
        setOn: { ...state.setOn, tokens: map > 0 ? state.turn : state.setOn.tokens, treasury: treasury > 0 ? state.turn : state.setOn.treasury },
      };
    }
    case 'undoBoatMaintain': {
      const record = state.boatUpkeep;
      const how = record?.turn === state.turn ? record.paid[action.index] : null;
      if (!record || !how) return state;
      const paid = record.paid.map((p, i) => (i === action.index ? null : p));
      return {
        ...state,
        board: {
          ...state.board,
          boats: how === 'destroy' ? Math.min(MAX_BOATS, state.board.boats + 1) : state.board.boats,
          tokens: state.board.tokens + (how === 'pop' ? 1 : 0),
        },
        funding: { ...state.funding, treasury: state.funding.treasury + (how === 'treasury' ? 1 : 0) },
        boatUpkeep: paid.some((p) => p !== null) ? { turn: state.turn, carried: record.carried, paid } : null,
      };
    }
    case 'expand': {
      // Tokens come from stock, so no more than stock holds; expanding again replaces the first.
      const back = state.expanded?.turn === state.turn ? state.expanded.added : 0;
      const tokens = Math.max(0, state.board.tokens - back);
      const stock = Math.max(0, TOKEN_POOL - tokens - state.funding.treasury);
      const added = Math.max(0, Math.min(stock, Math.round(action.added)));
      // Population on the map after expansion is the census, which sets the order of movement.
      return {
        ...state,
        board: { ...state.board, tokens: tokens + added },
        expanded: { turn: state.turn, added },
        census: { turn: state.turn, count: tokens + added },
        setOn: { ...state.setOn, tokens: state.turn },
      };
    }
    case 'undoExpand': {
      if (state.expanded?.turn !== state.turn) return state;
      return {
        ...state,
        board: { ...state.board, tokens: Math.max(0, state.board.tokens - state.expanded.added) },
        expanded: null,
        census: state.census?.turn === state.turn ? null : state.census,
      };
    }
    case 'setTurn': {
      const turn = turnNumber(action.turn, state.turn);
      const s = state.setOn;
      // Tax and census from turns after the corrected one didn't happen yet.
      const kept = <T extends { turn: number }>(r: T | null) => (r && r.turn <= turn ? r : null);
      return {
        ...state,
        turn,
        setOn: { cities: Math.min(turn, s.cities), tokens: Math.min(turn, s.tokens), treasury: Math.min(turn, s.treasury) },
        taxed: kept(state.taxed),
        expanded: kept(state.expanded),
        census: kept(state.census),
        built: kept(state.built),
        reduced: kept(state.reduced),
        boatBuild: kept(state.boatBuild),
        boatUpkeep: kept(state.boatUpkeep),
        ended: state.ended?.turn === turn ? state.ended : null,
        movedOn: state.movedOn === null ? null : Math.min(turn, state.movedOn),
      };
    }
    case 'toggleConsider': {
      const { name } = action;
      if (state.owned.includes(name) || isBarred(state, name)) return state;
      if (state.considering.includes(name)) {
        return { ...state, considering: state.considering.filter((n) => n !== name) };
      }
      if (state.freePick) {
        const a = rulesFor(state.block).byName.get(name);
        if (!a || !freePickMatches(a, state.freePick)) return state;
        return { ...state, considering: [name] };
      }
      return { ...state, considering: [...state.considering, name] };
    }
    case 'clearConsider':
      return { ...state, considering: [] };
    case 'toggleCalamity': {
      const { name } = action;
      if (state.calamities.includes(name)) return { ...state, calamities: state.calamities.filter((n) => n !== name) };
      if (!rulesFor(state.block).calamities.some((c) => c.name === name)) return state;
      return { ...state, calamities: [...state.calamities, name] };
    }
    case 'clearCalamities':
      return { ...state, calamities: [] };
    case 'buy':
      return buy(state, action.spend, action.force);
    case 'toggleGoal': {
      const { name } = action;
      if (state.goal.includes(name)) return { ...state, goal: state.goal.filter((n) => n !== name) };
      if (!rulesFor(state.block).byName.has(name)) return state;
      return { ...state, goal: [...state.goal, name] };
    }
    case 'clearGoal':
      return { ...state, goal: [] };
    case 'skipFreePick':
      return { ...state, freePick: null, considering: [] };
    case 'setView':
      return { ...state, view: { ...state.view, ...action.view } };
    case 'setCommodity': {
      const count = Math.max(0, Math.floor(action.count));
      const hand = { ...state.funding.hand };
      if (count > 0) hand[action.id] = count;
      else delete hand[action.id];
      const held = count > 0 ? state.funding.held : state.funding.held.filter((id) => id !== action.id);
      return { ...state, funding: { ...state.funding, hand, held } };
    }
    case 'toggleHeld': {
      const { held, hand } = state.funding;
      if (!hand[action.id]) return state;
      const next = held.includes(action.id) ? held.filter((id) => id !== action.id) : [...held, action.id];
      return { ...state, funding: { ...state.funding, held: next } };
    }
    case 'setHeritageModule': {
      // Only the optional module can be switched; the card comes with it.
      if (heritageOffer(state.block, state.playerCount) !== 'optional') return state;
      return { ...state, heritage: { enabled: action.enabled, has: action.enabled, use: false } };
    }
    case 'toggleHeritage':
      return state.heritage.has ? { ...state, heritage: { ...state.heritage, use: !state.heritage.use } } : state;
    case 'setTreasury':
      return { ...state, funding: { ...state.funding, treasury: Math.max(0, Math.floor(action.treasury)) } };
    case 'clearHand':
      return { ...state, funding: { ...state.funding, hand: {}, held: [] } };
    case 'resolveChoice': {
      const head = state.queue[0];
      if (head?.kind !== 'choice') return state;
      const creditPicks = { ...state.creditPicks, [head.source]: addCredits(state.creditPicks[head.source] ?? zeroCredits(), action.delta) };
      return drainQueue({ ...state, credits: addCredits(state.credits, action.delta), creditPicks, queue: state.queue.slice(1) });
    }
    case 'cancelChoice': {
      const head = state.queue[0];
      if (head?.kind !== 'choice' || !head.cancelable) return state;
      return drainQueue({ ...state, queue: state.queue.slice(1) });
    }
    case 'activateSpecial': {
      if (action.activation === 'oneVPAdvance') {
        return { ...state, freePick: 'oneVP', considering: [] };
      }
      const amount: ExtraCredit = action.activation === 'gain10' ? -10 : '10for10';
      return { ...state, queue: [...state.queue, { kind: 'choice', source: action.source, amount, cancelable: true }] };
    }
    case 'setBoard': {
      const board = { ...state.board, ...action.board };
      board.boats = Math.max(0, Math.min(MAX_BOATS, Math.round(board.boats) || 0));
      return { ...state, board };
    }
    case 'setBuildings': {
      const { civ, era } = action.buildings;
      if (civ != null && !buildingIn(state.block, civ, state.playerCount)) return state;
      if (era != null && !ERAS.some((e) => e.id === era)) return state;
      const buildings = { ...state.buildings, ...action.buildings };
      // Nothing is planned while the expansion is off.
      if (!buildings.enabled) Object.assign(buildings, { considering: false, sacrificing: [] });
      return { ...state, buildings };
    }
    case 'setNation': {
      const nation = buildingIn(state.block, action.civ, state.playerCount);
      if (!nation) return state;
      const next = { ...state, buildings: { ...state.buildings, civ: nation.id } };
      const side = seatGame(state.block, state.playerCount, nation.civ);
      return side === state.block ? next : switchCards(next, side);
    }
    case 'toggleSpecialBuilding': {
      const b = state.buildings;
      if (b.considering) return { ...state, buildings: { ...b, considering: false } };
      // One building in your own region, and not as a free pick.
      if (!buildingsOn(state) || b.owned || state.freePick) return state;
      return { ...state, buildings: { ...b, considering: true } };
    }
    case 'toggleBuildingGoal':
      return { ...state, buildings: { ...state.buildings, goal: !state.buildings.goal } };
    case 'chooseBuilding': {
      const b = state.buildings;
      if (state.queue[0]?.kind !== 'building' || !buildingIn(state.block, action.id, state.playerCount) || b.controlled.includes(action.id)) return state;
      const buildings = { ...b, owned: action.id, controlled: [...b.controlled, action.id] };
      return drainQueue({ ...state, buildings, queue: state.queue.slice(1) });
    }
    case 'setOwnedBuilding': {
      // A building already standing in your region, for games tracked from partway through.
      const b = state.buildings;
      if (!buildingsOn(state) || b.owned || !buildingIn(state.block, action.id, state.playerCount)) return state;
      const controlled = b.controlled.includes(action.id) ? b.controlled : [...b.controlled, action.id];
      return { ...state, buildings: { ...b, owned: action.id, controlled, considering: false } };
    }
    case 'toggleControl': {
      const b = state.buildings;
      if (!buildingIn(state.block, action.id, state.playerCount)) return state;
      if (b.controlled.includes(action.id)) {
        const controlled = b.controlled.filter((id) => id !== action.id);
        return { ...state, buildings: { ...b, controlled, sacrificing: b.sacrificing.filter((id) => id !== action.id) } };
      }
      return { ...state, buildings: { ...b, controlled: [...b.controlled, action.id] } };
    }
    case 'toggleSacrifice': {
      const b = state.buildings;
      if (b.sacrificing.includes(action.id)) return { ...state, buildings: { ...b, sacrificing: b.sacrificing.filter((id) => id !== action.id) } };
      if (!b.controlled.includes(action.id)) return state;
      return { ...state, buildings: { ...b, sacrificing: [...b.sacrificing, action.id] } };
    }
    case 'sacrificeBuilding': {
      const b = state.buildings;
      const keep = (ids: string[]) => ids.filter((id) => id !== action.id);
      return {
        ...state,
        buildings: { ...b, owned: b.owned === action.id ? null : b.owned, controlled: keep(b.controlled), sacrificing: keep(b.sacrificing) },
      };
    }
  }
}
