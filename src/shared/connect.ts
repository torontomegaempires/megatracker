// Signing in to Mega Games to record a new game in a group. The host's phone goes to Mega Games,
// which signs them in and has them pick a group they can record games for, then sends the phone
// back with a short-lived, single-use pass for that group. The create sheet's choices wait in this
// phone's storage across the trip. The pass is never stored: it is used for one create, then dropped.
// Someone joining a game can sign in the same way, to tie their seat to their account.
import type { ConnectError } from '@torontomegaempires/megagames-client';
import { CONNECT_ERRORS, CONNECT_FOR_PLAYER, CONNECT_FRAGMENT, CONNECT_PATH, CONNECT_PLAYER_NAME_MAX, CONNECT_PLAYERS_MAX, CONNECT_QUERY } from '@torontomegaempires/megagames-client';
import type { BlockId } from '../data';
import type { SharedAstMode } from '../engine/standings';

const PENDING_KEY = 'megatracker:pendingCreate';
const PENDING_JOIN_KEY = 'megatracker:pendingJoin';
/** How long the choices wait for the player to come back from signing in. */
const PENDING_MAX_AGE = 30 * 60_000;

/** The game a setup screen would start, when the game is created before this phone has one. */
export interface NewGameSetup {
  block: BlockId;
  playerCount: number;
  buildings: boolean;
  heritage: boolean;
}

/** The create sheet's choices, kept while the host signs in. */
export interface CreateDraft {
  playerName: string;
  /** The nation this phone already tracks, or '' to choose one in the lobby. */
  nation: string;
  astMode: SharedAstMode;
  gameName: string;
  isPublic: boolean;
  /** The exact number of players, when the game's range covers more than one and it matters. */
  playerCount?: number;
  /** Set when creating from the setup screen: the game to start on this phone. */
  setup: NewGameSetup | null;
}

interface Pending<T> {
  state: string;
  at: number;
  draft: T;
}

/** The group Mega Games signed the host in for, and the pass that records one game in it. */
export interface GroupPass {
  grant: string;
  group: { slug: string; name: string };
  /** Names on the group's roster, for the host to pick their own player from. May be empty. */
  players: string[];
}

/** What came back from Mega Games: the saved choices, and the pass or why there is none. */
export interface SignInReturn {
  draft: CreateDraft;
  pass: GroupPass | null;
  /** `no_group`: the host can't record games for any group; `cancelled`; `failed` for anything else Mega Games said. */
  error: ConnectError | 'failed' | null;
}

/** The game being joined, kept while the player signs in. */
export interface JoinDraft {
  code: string;
  name: string;
}

/** Mega Games' answer to a player signing in to join a game. */
export interface JoinReturn {
  draft: JoinDraft;
  /** The single-use pass that ties one seat to their account, and the name on it, if it has one. */
  pass: PlayerPass | null;
  error: ConnectError | 'failed' | null;
}

export interface PlayerPass {
  pass: string;
  name: string | null;
}

export interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

function randomState(): string {
  const bytes = new Uint8Array(16);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}

/**
 * Saves the draft and returns the Mega Games address to send the phone to. Mega Games sends it
 * back to `returnTo` with the answer in the address's fragment, which never reaches a server.
 */
export function prepareSignIn(baseUrl: string, returnTo: string, draft: CreateDraft, storage: StorageLike | null, now = Date.now()): string {
  return connectUrl(baseUrl, returnTo, keep(PENDING_KEY, draft, storage, now)).toString();
}

/** The same for a player signing in to join a game: no group is involved. */
export function prepareJoinSignIn(baseUrl: string, returnTo: string, draft: JoinDraft, storage: StorageLike | null, now = Date.now()): string {
  const url = connectUrl(baseUrl, returnTo, keep(PENDING_JOIN_KEY, draft, storage, now));
  url.searchParams.set(CONNECT_QUERY.for, CONNECT_FOR_PLAYER);
  return url.toString();
}

/** Keeps a draft for the way back, and returns the state that will match it. */
function keep<T>(key: string, draft: T, storage: StorageLike | null, now: number): string {
  const pending: Pending<T> = { state: randomState(), at: now, draft };
  storage?.setItem(key, JSON.stringify(pending));
  return pending.state;
}

function connectUrl(baseUrl: string, returnTo: string, state: string): URL {
  const url = new URL(CONNECT_PATH, baseUrl);
  url.searchParams.set(CONNECT_QUERY.return, returnTo);
  url.searchParams.set(CONNECT_QUERY.state, state);
  return url;
}

/** The kept draft this state belongs to, used up, or null for another tab's, an old link's or one kept too long. */
function takeKept<T>(key: string, state: string, storage: StorageLike | null, now: number): T | null {
  let pending: Pending<T> | null = null;
  try {
    const raw = storage?.getItem(key);
    pending = raw ? (JSON.parse(raw) as Pending<T>) : null;
  } catch {
    pending = null;
  }
  storage?.removeItem(key);
  if (!pending || pending.state !== state || now - pending.at > PENDING_MAX_AGE || now < pending.at) return null;
  return pending.draft;
}

/**
 * Reads Mega Games' answer from an address (`#mg_state=…&mg_grant=…&mg_group=…&mg_group_name=…`,
 * or `#mg_state=…&mg_error=…`). Returns null when the address carries no answer, or one that
 * doesn't match the draft this phone saved (another tab, an old link, or too late). Either way the
 * saved draft is used up.
 */
export function readSignInReturn(hash: string, storage: StorageLike | null, now = Date.now()): SignInReturn | null {
  const params = new URLSearchParams(hash.replace(/^#/, ''));
  const state = params.get(CONNECT_FRAGMENT.state);
  if (!state) return null;
  const draft = takeKept<CreateDraft>(PENDING_KEY, state, storage, now);
  if (!draft) return null;
  const grant = params.get(CONNECT_FRAGMENT.grant);
  const slug = params.get(CONNECT_FRAGMENT.group);
  const name = params.get(CONNECT_FRAGMENT.groupName);
  if (grant && slug && name) return { draft, pass: { grant, group: { slug, name }, players: rosterNames(params) }, error: null };
  return { draft, pass: null, error: errorIn(params) };
}

/** Reads Mega Games' answer to a player signing in (`#mg_state=…&mg_pass=…&mg_name=…`), on the same terms. */
export function readJoinReturn(hash: string, storage: StorageLike | null, now = Date.now()): JoinReturn | null {
  const params = new URLSearchParams(hash.replace(/^#/, ''));
  const state = params.get(CONNECT_FRAGMENT.state);
  if (!state) return null;
  const draft = takeKept<JoinDraft>(PENDING_JOIN_KEY, state, storage, now);
  if (!draft) return null;
  const pass = params.get(CONNECT_FRAGMENT.pass);
  if (pass) return { draft, pass: { pass, name: params.get(CONNECT_FRAGMENT.name)?.trim().slice(0, CONNECT_PLAYER_NAME_MAX) || null }, error: null };
  return { draft, pass: null, error: errorIn(params) };
}

function errorIn(params: URLSearchParams): ConnectError | 'failed' {
  const error = params.get(CONNECT_FRAGMENT.error);
  return error && (CONNECT_ERRORS as readonly string[]).includes(error) ? (error as ConnectError) : 'failed';
}

function rosterNames(params: URLSearchParams): string[] {
  const names = params.getAll(CONNECT_FRAGMENT.player).map((n) => n.trim().slice(0, CONNECT_PLAYER_NAME_MAX)).filter(Boolean);
  return [...new Set(names)].slice(0, CONNECT_PLAYERS_MAX);
}

/** What to tell the host when Mega Games came back without a pass. */
export function signInErrorText(error: ConnectError | 'failed'): string {
  if (error === 'no_group') return 'Your Mega Games account can’t record games for any group. Create the game without a group, or ask a group’s owner to make you a recorder.';
  if (error === 'cancelled') return 'Sign-in was cancelled. Sign in again, or create the game without a group.';
  return 'Mega Games couldn’t sign you in. Try again, or create the game without a group.';
}

/** The same for a player joining, who can always carry on with just a name. */
export function joinSignInErrorText(error: ConnectError | 'failed'): string {
  return error === 'cancelled' ? 'You’re not signed in. Enter your name to join without an account.' : 'Mega Games couldn’t sign you in. Try again, or enter your name to join without an account.';
}
