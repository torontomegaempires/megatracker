// Megatracker's side of the Mega Games live-game API: which server to use (or the in-memory mock),
// and how a Megatracker game maps onto the API's games and seats.
import type { CreateGameRequest, LiveClient, LiveGame, SeatUpdateRequest } from '@torontomegaempires/megagames-client';
import { createLiveClient } from '@torontomegaempires/megagames-client';
import type { MockLiveApi } from '@torontomegaempires/megagames-client/mock';
import type { BlockId } from '../data';
import { BLOCKS, rulesFor } from '../data';
import type { SeatScore, SeatSnapshot, SharedAstMode } from '../engine/standings';
import { cleanSnapshot, standings } from '../engine/standings';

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

/** What a game carries beyond the published contract: Mega Games reads these on create and returns them. */
export interface GameDetails {
  /** The game's name, such as "Gilded Trireme". */
  name?: string;
  /** The day it was played, YYYY-MM-DD, as the host's phone saw it. */
  playedOn?: string;
  /** Listed on Mega Games' pages; otherwise only the group's members and anyone with the code see it. */
  isPublic?: boolean;
}

/** A create request with the game's details and, to record it in a group, the pass from signing in. */
export type CreateRequest = CreateGameRequest & GameDetails & { groupGrant?: string };

/** The details of a game Mega Games sent, when it sent them (older servers don't). */
export function detailsOf(game: LiveGame): GameDetails {
  const g = game as LiveGame & Record<string, unknown>;
  const out: GameDetails = {};
  if (typeof g.name === 'string') out.name = g.name;
  if (typeof g.playedOn === 'string') out.playedOn = g.playedOn;
  if (typeof g.isPublic === 'boolean') out.isPublic = g.isPublic;
  return out;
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
  const res = await (await loadMock()).fetch(input, init);
  return withMockDetails(String(input instanceof Request ? input.url : input), init, res);
};

/**
 * The published mock doesn't know a game's name, date, visibility or group yet. In development,
 * keep what the phone sent on create and add it to every game the mock returns, so the Game tab
 * shows them as Mega Games will. A pass of `mock` records the game in a pretend group.
 */
const mockDetails = new Map<string, GameDetails & { group: LiveGame['group'] }>();
async function withMockDetails(url: string, init: RequestInit | undefined, res: Response): Promise<Response> {
  if (!res.headers.get('content-type')?.includes('json')) return res;
  const body = (await res.json()) as Record<string, unknown>;
  const game = (body.game ?? body) as Record<string, unknown>;
  if (init?.method?.toUpperCase() === 'POST' && new URL(url).pathname === '/api/v1/games' && res.ok && typeof game.code === 'string') {
    const sent = JSON.parse(String(init.body)) as CreateRequest;
    mockDetails.set(game.code, {
      name: sent.name ?? 'Live game',
      playedOn: sent.playedOn,
      isPublic: sent.isPublic ?? false,
      group: sent.groupGrant === 'mock' ? { slug: 'toronto', name: 'Toronto Mega Empires (mock)' } : null,
    });
  }
  const extra = typeof game.code === 'string' ? mockDetails.get(game.code) : undefined;
  if (extra) Object.assign(game, extra, { inGroup: !!extra.group });
  return new Response(JSON.stringify(body), { status: res.status, statusText: res.statusText, headers: res.headers });
}

export const client: LiveClient = createLiveClient({
  baseUrl: BASE_URL,
  fetch: USE_MOCK ? mockFetch : (input, init) => fetch(input, init),
});

/** Mega Games' edition slug for each of Megatracker's games. */
export const EDITION: Record<BlockId, string> = {
  west: 'the-west',
  east: 'the-east',
  fareast: 'the-far-east',
  mega: 'mega-empires',
};
const BLOCK_OF = Object.fromEntries(Object.entries(EDITION).map(([b, e]) => [e, b])) as Record<string, BlockId>;
export const blockOfEdition = (slug: string): BlockId | null => BLOCK_OF[slug] ?? null;

/** Editions whose Advances Mega Games knows; for the others a seat sends no Advance list. */
const ADVANCE_EDITIONS = new Set<BlockId>(['west', 'east']);

/** An Advance's slug in Mega Games: its name in lower case, words joined by hyphens. */
export const advanceSlug = (name: string) =>
  name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');

const MAX_PLAYERS: Record<BlockId, number> = { west: 9, east: 9, fareast: 11, mega: 18 };

/**
 * The most seats a game may take. Megatracker saves a player-count range by its lowest count
 * (7 for 7–8), so the game is made with room for the top of the range.
 */
export function seatCap(block: BlockId, playerCount: number): number {
  const counts = BLOCKS[block].playerCounts.map((p) => p.value);
  const next = counts.find((c) => c > playerCount);
  return next ? next - 1 : MAX_PLAYERS[block];
}

/** Megatracker's player-count choice for a game made with room for `cap` seats. */
export function playerCountOf(block: BlockId, cap: number | null): number {
  const counts = BLOCKS[block].playerCounts.map((p) => p.value);
  if (cap === null) return counts[0];
  return [...counts].reverse().find((c) => c <= cap) ?? counts[0];
}

/** What Megatracker keeps in a seat's `state`: enough to score it the same way on every phone. */
export interface SeatState {
  app: 'megatracker';
  v: 1;
  snapshot: SeatSnapshot;
  astMode: SharedAstMode;
  playerCount: number;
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

/**
 * A seat's save: the snapshot for other phones, plus the score, cities, A.S.T. position and
 * Advances Mega Games records. `total` is the score the standings give this seat.
 */
export function seatUpdate(setup: SeatSetup, snapshot: SeatSnapshot, total: number): SeatUpdateRequest {
  const state: SeatState = { app: 'megatracker', v: 1, snapshot, astMode: setup.astMode, playerCount: setup.playerCount };
  const update: SeatUpdateRequest = {
    state: state as unknown as Record<string, unknown>,
    score: total,
    cities: snapshot.cities,
    astPos: snapshot.astPosition,
  };
  if (ADVANCE_EDITIONS.has(setup.block)) update.advances = snapshot.owned.map((name) => ({ advance: advanceSlug(name) }));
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
  asOf: string;
  standings: StandingView[];
}

/** The snapshot a seat shows: its own state when a Megatracker phone saved it, or what Mega Games holds. */
function snapshotOfSeat(block: BlockId, seat: LiveGame['seats'][number]): SeatSnapshot {
  const own = seatStateOf(seat.state)?.snapshot;
  if (own) return cleanSnapshot(block, own);
  const bySlug = new Map(rulesFor(block).advances.map((a) => [advanceSlug(a.name), a.name]));
  return cleanSnapshot(block, {
    owned: seat.advances.map((a) => bySlug.get(a.advance)).filter(Boolean),
    cities: seat.cities ?? 0,
    astPosition: seat.astPos ?? 1,
    buildings: null,
  });
}

/** Scores a game from Mega Games, or null when it is for an edition Megatracker doesn't track. */
export function toTableView(game: LiveGame, replace?: { seat: number; snapshot: SeatSnapshot }): TableView | null {
  const block = blockOfEdition(game.edition.slug);
  if (!block) return null;
  const hostState = seatStateOf(game.seats.find((s) => s.host)?.state);
  const astMode: SharedAstMode = hostState?.astMode === 'expert' ? 'expert' : 'basic';
  const playerCount =
    typeof hostState?.playerCount === 'number' && BLOCKS[block].playerCounts.some((p) => p.value === hostState.playerCount)
      ? hostState.playerCount
      : playerCountOf(block, game.playerCount);
  const bySeat = new Map(game.seats.map((s) => [String(s.seat), s]));
  const rows = standings(
    block,
    astMode,
    game.seats.map((s) => ({
      id: String(s.seat),
      name: s.name,
      nation: s.nation,
      snapshot: replace?.seat === s.seat ? replace.snapshot : snapshotOfSeat(block, s),
    })),
  );
  const details = detailsOf(game);
  return {
    code: game.code,
    name: details.name && details.name !== 'Live game' ? details.name : null,
    playedOn: details.playedOn ?? null,
    isPublic: details.isPublic ?? null,
    group: game.inGroup ? game.group : null,
    block,
    playerCount,
    astMode,
    status: game.status === 'live' ? 'active' : 'ended',
    asOf: game.asOf,
    standings: rows.map((r) => {
      const s = bySeat.get(r.id)!;
      return { seat: s.seat, name: s.name, nation: s.nation, host: s.host, rank: r.rank, score: r.score, updatedAt: s.updatedAt };
    }),
  };
}

/** This seat's total in the standings if it had this snapshot: the solo A.S.T. bonus depends on everyone. */
export function totalWith(game: LiveGame | null, seat: number, setup: SeatSetup, snapshot: SeatSnapshot): number {
  if (game) {
    const row = toTableView(game, { seat, snapshot })?.standings.find((r) => r.seat === seat);
    if (row) return row.score.total;
  }
  return standings(setup.block, setup.astMode, [{ id: 'me', name: '', nation: '', snapshot }])[0].score.total;
}
