// Megatracker's side of the Mega Games live-game API: which server to use (or the in-memory mock),
// and how a Megatracker game maps onto the API's games and seats.
import type { AdvanceInput, FarEastBox, LiveClient, LiveGame, SeatUpdateRequest, TurnCheckpoint as SentCheckpoint } from '@torontomegaempires/megagames-client';
import { CHECKPOINT_PHASES, createLiveClient, FAR_EAST_BOXES, POPULATION_RANGE, TREASURY_RANGE, TURN_RANGE } from '@torontomegaempires/megagames-client';
import type { MockLiveApi } from '@torontomegaempires/megagames-client/mock';
import type { BlockId, Credits } from '../data';
import { BLOCKS, COLORS, playerCountRange, rulesFor, seatGame } from '../data';
import type { GameState } from '../engine/game';
import type { SeatScore, SeatSnapshot, SharedAstMode } from '../engine/standings';
import { cleanSnapshot, standings } from '../engine/standings';
import { movesLast } from '../engine/sequence';
import { FeedbackQueue } from './feedback';

export const PRODUCTION_URL = 'https://megagames.torontomegaempires.com';

/**
 * `VITE_MEGAGAMES_URL` picks the server: a URL, or `mock` for the in-memory mock. Unset, the dev
 * server uses the mock and builds use Mega Games itself.
 */
const configured = (import.meta.env.VITE_MEGAGAMES_URL as string | undefined)?.trim();
export const USE_MOCK = configured === 'mock' || (!configured && import.meta.env.DEV);
const BASE_URL = USE_MOCK ? 'http://mock.megagames.test' : (configured || PRODUCTION_URL);
/** Mega Games' website, for links and signing in: the server's own, or production's with the mock. */
export const SITE_URL = USE_MOCK ? PRODUCTION_URL : BASE_URL;

/**
 * Whether the create sheet offers signing in to Mega Games to record the game in a group (Mega
 * Games' `/connect/megatracker`, live since Mega Games v0.4.0). Set `VITE_MEGAGAMES_SIGNIN=off` to
 * hide it, for example against a Mega Games without that page.
 */
export const GROUP_SIGNIN = (import.meta.env.VITE_MEGAGAMES_SIGNIN as string | undefined)?.trim() !== 'off';

let mock: Promise<MockLiveApi> | null = null;
/** The one mock this page uses, loaded only when needed so builds for players don't carry it. */
export function loadMock(): Promise<MockLiveApi> {
  mock ??= import('@torontomegaempires/megagames-client/mock').then((m) => m.createMockLiveApi());
  return mock;
}

/** The game's page on Mega Games, once it is in a group. */
export function gamePageUrl(view: Pick<TableView, 'code' | 'group'>): string | null {
  return view.group ? new URL(`/g/${encodeURIComponent(view.group.slug)}/live/${view.code}`, SITE_URL).toString() : null;
}

/** The link a recorder opens to claim a game made without a group into theirs. The token stays in the fragment. */
export function claimUrl(code: string, creatorToken: string): string {
  return `${new URL(`/claim/${code}`, SITE_URL).toString()}#${creatorToken}`;
}

/**
 * The mock never touches the network, so to try the offline queue in development, set
 * `megagamesOffline = true` in the browser console (and back to false to come online).
 */
const mockFetch: typeof fetch = async (input, init) => {
  if ((globalThis as { megagamesOffline?: boolean }).megagamesOffline) throw new TypeError('Failed to fetch (megagamesOffline)');
  return (await loadMock()).fetch(input, init);
};

export const client: LiveClient = createLiveClient({
  baseUrl: BASE_URL,
  fetch: USE_MOCK ? mockFetch : (input, init) => fetch(input, init),
});

/**
 * Mega Games' edition slug for each of Megatracker's games. Mega Games has no editions yet for
 * The Far East's North and South boxes, so their shared games are The Far East's, which plays by
 * the same rules and cards for 3–5 players.
 */
export const EDITION: Record<BlockId, string> = {
  west: 'the-west',
  east: 'the-east',
  fareast: 'the-far-east',
  fenorth: 'the-far-east',
  fesouth: 'the-far-east',
  mega: 'mega-empires',
  silk: 'mega-empires',
  silkfe: 'mega-empires',
  silk3: 'mega-empires',
  silk3fe: 'mega-empires',
};
const BLOCK_OF: Record<string, BlockId> = { 'the-west': 'west', 'the-east': 'east', 'the-far-east': 'fareast', 'mega-empires': 'mega' };
/** The Far East's boxes, by Mega Games' names for them. */
const BLOCK_OF_BOX: Record<FarEastBox, BlockId> = { north: 'fenorth', south: 'fesouth' };
/** The box to create a game with, for a game that is only one of The Far East's. */
export const boxOfBlock = (block: BlockId): FarEastBox | undefined => FAR_EAST_BOXES.find((b) => BLOCK_OF_BOX[b] === block);

/** Mega Empires' games, by the boxes combined. A Mega Games from before combinations says nothing: The West and The East. */
const BLOCK_OF_COMBINATION: Record<string, BlockId> = { 'west-east': 'mega', 'east-far-east': 'silk', 'west-east-far-east': 'silk3' };
/** The game an edition and combination make, or null for one Megatracker doesn't track. */
export function blockOfEdition(slug: string, combination?: string | null): BlockId | null {
  const block = BLOCK_OF[slug] ?? null;
  return block === 'mega' && combination ? (BLOCK_OF_COMBINATION[combination] ?? null) : block;
}

/**
 * An Advance as Mega Games records it: with the card's free credits as `creditChoice` and, for
 * The Four Arts' token given up and the tokens Mechanical Clock gains or Esoteric Doctrine
 * exchanges, the net change as `creditTokens`.
 */
export function advanceInput(block: BlockId, name: string, picks: Partial<Credits> | undefined): AdvanceInput {
  const input: AdvanceInput = { advance: advanceSlug(name) };
  if (!picks) return input;
  const free = rulesFor(block).byName.get(name)?.extraCredit;
  const choice: Partial<Credits> = {};
  const tokens: Partial<Credits> = {};
  for (const c of COLORS) {
    const v = picks[c] ?? 0;
    if (v === 0) continue;
    // A card with free credits splits them; anything it gives up, or a special's exchange, is tokens.
    if (free !== undefined && free !== '10for10' && v > 0) choice[c] = v;
    else tokens[c] = v;
  }
  if (Object.keys(choice).length > 0) input.creditChoice = choice as Record<string, number>;
  if (Object.keys(tokens).length > 0) input.creditTokens = tokens as Record<string, number>;
  return input;
}

/** An Advance's slug in Mega Games: its name in lower case, words joined by hyphens. */
export const advanceSlug = (name: string) =>
  name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');

/**
 * The most seats a game may take. Megatracker saves a player-count range by its lowest count
 * (7 for 7–8), so the game is made with room for the top of the range. In Mega Empires the host
 * gives the exact count, as Mega Games works out each nation's block from it.
 */
export function seatCap(block: BlockId, playerCount: number): number {
  return BLOCKS[block].combination ? playerCount : playerCountRange(block, playerCount).max;
}

/** Megatracker's player-count choice for a game made with room for `cap` seats. */
export function playerCountOf(block: BlockId, cap: number | null): number {
  if (cap === null) return BLOCKS[block].playerCounts[0].value;
  const { value, max } = playerCountRange(block, cap);
  return BLOCKS[block].combination ? Math.max(value, Math.min(max, cap)) : value;
}

/** What Megatracker keeps in a seat's `state`: enough to score it the same way on every phone. */
export interface SeatState {
  app: 'megatracker';
  v: 1;
  snapshot: SeatSnapshot;
  astMode: SharedAstMode;
  playerCount: number;
  /** The game this phone tracks, when it is a box of the edition's game (The Far East – North). */
  block?: BlockId;
}

function seatStateOf(raw: unknown): Partial<SeatState> | null {
  if (!raw || typeof raw !== 'object') return null;
  const s = raw as Partial<SeatState>;
  return s.app === 'megatracker' ? s : null;
}

/** How this phone's seat is set up: the game's edition, era guide and size. */
export interface SeatSetup {
  block: BlockId;
  astMode: SharedAstMode;
  playerCount: number;
}

/** The board and turn a seat sends Mega Games, with the checkpoint this phone recorded last. */
export interface SeatProgress {
  population: number;
  treasury: number;
  turn: number;
  checkpoint: SentCheckpoint | null;
}

const within = (n: number, [min, max]: readonly [number, number]) => Math.max(min, Math.min(max, Math.round(n)));

/**
 * What this phone sends about its board and turns. Numbers are kept in Mega Games' ranges, since
 * one out of range would get the whole save refused. The checkpoint is the one recorded most
 * recently (a turn ended again replaces its earlier one), without the time it was recorded.
 */
export function progressOf(state: Pick<GameState, 'board' | 'funding' | 'turn' | 'turns'>): SeatProgress {
  const latest = state.turns.reduce<GameState['turns'][number] | null>((a, c) => (!a || c.at >= a.at ? c : a), null);
  const phase = latest && (CHECKPOINT_PHASES as readonly string[]).includes(latest.phase) ? latest : null;
  return {
    population: within(state.board.tokens, POPULATION_RANGE),
    treasury: within(state.funding.treasury, TREASURY_RANGE),
    turn: within(state.turn, TURN_RANGE),
    checkpoint: phase && {
      turn: within(phase.turn, TURN_RANGE),
      phase: phase.phase,
      cities: phase.cities,
      population: within(phase.population, POPULATION_RANGE),
      treasury: within(phase.treasury, TREASURY_RANGE),
      astPos: phase.astPos,
      score: phase.score,
    },
  };
}

/**
 * A seat's save: the snapshot for other phones, plus the score, cities, A.S.T. position and
 * Advances Mega Games records, and with `progress` the population, treasury, turn and last
 * checkpoint. `total` is the score the standings give this seat.
 */
export function seatUpdate(setup: SeatSetup, snapshot: SeatSnapshot, total: number, progress?: SeatProgress): SeatUpdateRequest {
  const state: SeatState = { app: 'megatracker', v: 1, snapshot, astMode: setup.astMode, playerCount: setup.playerCount };
  if (BLOCKS[setup.block].partOf && !BLOCKS[setup.block].combination) state.block = setup.block;
  const update: SeatUpdateRequest = {
    state: state as unknown as Record<string, unknown>,
    score: total,
    cities: snapshot.cities,
    astPos: snapshot.astPosition,
    advances: snapshot.owned.map((name) => advanceInput(setup.block, name, snapshot.creditPicks?.[name])),
  };
  if (progress) {
    update.population = progress.population;
    update.treasury = progress.treasury;
    update.turn = progress.turn;
    if (progress.checkpoint) update.checkpoint = progress.checkpoint;
  }
  return update;
}

export type GameStatus = 'active' | 'ended';

export interface StandingView {
  seat: number;
  name: string;
  nation: string;
  host: boolean;
  rank: number;
  score: SeatScore;
  updatedAt: string;
  /** The turn the seat's phone is on, or null when it hasn't said (an older phone or Mega Games). */
  turn: number | null;
  /** The seat's latest census, or null when it hasn't taken one. */
  census: { turn: number; count: number } | null;  /** Holds Military or Military Strategy, so moves after everyone without. */
  movesLast: boolean;
  /** The turn the seat has ended and is waiting on, if any. */
  ended: number | null;
  /** The host moved the table on past this turn. */
  movedOn: number | null;
}

/** A game as the Game tab shows it: Mega Games' game, scored with Megatracker's rules. */
export interface TableView {
  code: string;
  /** The game's name and played date; null from a Mega Games that doesn't send them. */
  name: string | null;
  playedOn: string | null;
  /** Null when Mega Games didn't say. */
  isPublic: boolean | null;
  /** The group the game is recorded in, if any. */
  group: { slug: string; name: string } | null;
  block: BlockId;
  playerCount: number;
  astMode: SharedAstMode;
  status: GameStatus;
  /** Players are gathering and choosing nations: the host hasn't started the game. */
  lobby: boolean;
  /** The host still has to choose a nation before anyone knows which of the game's boxes is played. */
  boxUnknown: boolean;
  /** False while nobody has said which side of the A.S.T. is played, so `astMode` is only a default. */
  astKnown: boolean;
  asOf: string;
  standings: StandingView[];
  /** Who has joined without choosing a nation yet, before or after the start. */
  waiting: WaitingView[];
}

export interface WaitingView {
  seat: number;
  name: string;
  host: boolean;
}

/** The snapshot a seat shows: its own state when a Megatracker phone saved it, or what Mega Games holds. */
function snapshotOfSeat(table: BlockId, playerCount: number, seat: LiveGame['seats'][number]): SeatSnapshot {
  const block = seatGame(table, playerCount, seat.nation);
  const own = seatStateOf(seat.state)?.snapshot;
  if (own) return cleanSnapshot(block, own, playerCount);
  const bySlug = new Map(rulesFor(block).advances.map((a) => [advanceSlug(a.name), a.name]));
  return cleanSnapshot(block, {
    owned: seat.advances.map((a) => bySlug.get(a.advance)).filter(Boolean),
    cities: seat.cities ?? 0,
    astPosition: seat.astPos ?? 1,
    buildings: null,
  });
}

/** Scores a game from Mega Games, or null when it is for an edition Megatracker doesn't track. */
export function toTableView(game: LiveGame, replace?: { seat: number; snapshot: SeatSnapshot; turn?: number }): TableView | null {
  const edition = blockOfEdition(game.edition.slug, game.combination?.slug);
  if (!edition) return null;
  const hostSeat = game.seats.find((s) => s.host);
  const hostState = seatStateOf(hostSeat?.state);
  // The Far East with 3 to 5 players is one of its boxes. The game says which from the start; from a
  // Mega Games before that (client 0.10.0), only the host's seat does, once it has a nation.
  const smallest = BLOCKS[edition].playerCounts[0].value;
  const boxUnknown = edition === 'fareast' && !game.box && !hostSeat && game.playerCount !== null && game.playerCount < smallest;
  const box = (edition === 'fareast' && game.box && BLOCK_OF_BOX[game.box]) || hostState?.block;
  const block = typeof box === 'string' && box in BLOCKS && BLOCKS[box].partOf === edition && !BLOCKS[box].combination ? box : edition;
  const saidAst = game.astMode ?? hostState?.astMode;
  const astMode: SharedAstMode = saidAst === 'expert' ? 'expert' : 'basic';
  const playerCount =
    typeof hostState?.playerCount === 'number' && playerCountOf(block, hostState.playerCount) === hostState.playerCount
      ? hostState.playerCount
      : boxUnknown
        ? game.playerCount!
        : playerCountOf(block, game.playerCount);
  const bySeat = new Map(game.seats.map((s) => [String(s.seat), s]));
  const snapshots = new Map(game.seats.map((s) => [String(s.seat), replace?.seat === s.seat ? replace.snapshot : snapshotOfSeat(block, playerCount, s)]));
  const rows = standings(
    block,
    astMode,
    game.seats.map((s) => ({ id: String(s.seat), name: s.name, nation: s.nation, snapshot: snapshots.get(String(s.seat))! })),
    playerCount,
  );
  return {
    code: game.code,
    // An older Mega Games sends none of these (or calls every game 'Live game').
    name: game.name && game.name !== 'Live game' ? game.name : null,
    playedOn: game.playedOn ?? null,
    isPublic: typeof game.isPublic === 'boolean' ? game.isPublic : null,
    group: game.inGroup ? game.group : null,
    block,
    playerCount,
    astMode,
    status: game.status === 'live' ? 'active' : 'ended',
    // A Mega Games from before lobbies sends neither.
    lobby: game.lobby === true,
    boxUnknown,
    astKnown: !!saidAst,
    waiting: (game.waiting ?? []).map(({ seat, name, host }) => ({ seat, name, host })),
    asOf: game.asOf,
    standings: rows.map((r) => {
      const s = bySeat.get(r.id)!;
      const turn = replace?.seat === s.seat && replace.turn !== undefined ? replace.turn : typeof s.turn === 'number' ? s.turn : null;
      const snap = snapshots.get(r.id);
      const census = snap?.census ?? null;
      return {
        seat: s.seat,
        name: s.name,
        nation: s.nation,
        host: s.host,
        rank: r.rank,
        score: r.score,
        updatedAt: s.updatedAt,
        turn,
        census,
        movesLast: movesLast(snap?.owned ?? []),
        ended: snap?.ended ?? null,
        movedOn: snap?.movedOn ?? null,
      };
    }),
  };
}

/** This seat's total in the standings if it had this snapshot: the solo A.S.T. bonus depends on everyone. */
export function totalWith(game: LiveGame | null, seat: number, setup: SeatSetup, snapshot: SeatSnapshot): number {
  if (game) {
    const row = toTableView(game, { seat, snapshot })?.standings.find((r) => r.seat === seat);
    if (row) return row.score.total;
  }
  return standings(setup.block, setup.astMode, [{ id: 'me', name: '', nation: '', snapshot }], setup.playerCount)[0].score.total;
}

/** Feedback for Mega Games' inbox, waiting in localStorage when it can't be sent at once. */
export const feedbackQueue = new FeedbackQueue(typeof localStorage === 'undefined' ? null : localStorage, (request) =>
  client.sendFeedback(request),
);
