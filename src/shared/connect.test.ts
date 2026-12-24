import { describe, expect, it } from 'vitest';
import type { CreateDraft, StorageLike } from './connect';
import { prepareJoinSignIn, prepareSignIn, readJoinReturn, readSignInReturn } from './connect';
import { GAME_NAME_MAX, GAME_NAME_WORDS } from '@torontomegaempires/megagames-client';
import { localDate, suggestGameName } from './gameNames';

function memoryStorage(): StorageLike & { data: Map<string, string> } {
  const data = new Map<string, string>();
  return { data, getItem: (k) => data.get(k) ?? null, setItem: (k, v) => void data.set(k, v), removeItem: (k) => void data.delete(k) };
}

const draft: CreateDraft = {
  playerName: 'Ann',
  nation: 'Rome',
  astMode: 'expert',
  gameName: 'Gilded Trireme',
  isPublic: true,
  setup: { block: 'west', playerCount: 7, buildings: true, heritage: false },
};

/** Signs in and has "Mega Games" answer with these fragment parameters. */
function roundTrip(answer: Record<string, string | string[]>, storage = memoryStorage(), opts: { state?: string; later?: number } = {}) {
  const url = new URL(prepareSignIn('https://megagames.example', 'https://megatracker.example/', draft, storage, 1000));
  const state = opts.state ?? url.searchParams.get('state')!;
  const query = new URLSearchParams({ mg_state: state });
  for (const [k, v] of Object.entries(answer)) for (const x of [v].flat()) query.append(k, x);
  const hash = `#${query}`;
  return { url, storage, result: readSignInReturn(hash, storage, 1000 + (opts.later ?? 0)) };
}

describe('signing in to Mega Games to record a game', () => {
  it('sends the host to Mega Games with where to come back and a fresh state', () => {
    const { url } = roundTrip({});
    expect(url.origin + url.pathname).toBe('https://megagames.example/connect/megatracker');
    expect(url.searchParams.get('return')).toBe('https://megatracker.example/');
    expect(url.searchParams.get('state')).toMatch(/^[0-9a-f]{32}$/);
  });

  it('comes back with the pass, the group and the choices made before leaving', () => {
    const { result, storage } = roundTrip({ mg_grant: 'pass-1', mg_group: 'toronto', mg_group_name: 'Toronto Mega Empires' });
    expect(result).toEqual({ draft, pass: { grant: 'pass-1', group: { slug: 'toronto', name: 'Toronto Mega Empires' }, players: [] }, error: null });
    const withRoster = roundTrip({ mg_grant: 'p', mg_group: 't', mg_group_name: 'T', mg_player: ['Ann', ' Bo ', 'Ann', ''] }).result;
    expect(withRoster?.pass?.players).toEqual(['Ann', 'Bo']);
    // The choices are used up, and the pass was never stored.
    expect(storage.data.size).toBe(0);
  });

  it('says why when Mega Games sends no pass', () => {
    expect(roundTrip({ mg_error: 'no_group' }).result).toEqual({ draft, pass: null, error: 'no_group' });
    expect(roundTrip({ mg_error: 'cancelled' }).result?.error).toBe('cancelled');
    expect(roundTrip({}).result?.error).toBe('failed');
    expect(roundTrip({ mg_error: '<script>' }).result?.error).toBe('failed');
  });

  it('ignores an answer that is not for this phone’s sign-in, or comes too late', () => {
    expect(roundTrip({ mg_grant: 'p', mg_group: 't', mg_group_name: 'T' }, memoryStorage(), { state: 'someone-else' }).result).toBeNull();
    expect(roundTrip({ mg_grant: 'p', mg_group: 't', mg_group_name: 'T' }, memoryStorage(), { later: 31 * 60_000 }).result).toBeNull();
    expect(readSignInReturn('#mg_grant=p', memoryStorage())).toBeNull();
    expect(readSignInReturn('', memoryStorage())).toBeNull();
  });

  it('can only be used once', () => {
    const storage = memoryStorage();
    const url = new URL(prepareSignIn('https://megagames.example', 'https://megatracker.example/', draft, storage, 1000));
    const hash = `#mg_state=${url.searchParams.get('state')}&mg_grant=p&mg_group=t&mg_group_name=T`;
    expect(readSignInReturn(hash, storage, 1000)).not.toBeNull();
    expect(readSignInReturn(hash, storage, 1000)).toBeNull();
  });
});

describe('signing in to Mega Games to join a game', () => {
  const join = { code: 'K7QX', name: 'An' };
  const trip = (answer: Record<string, string>, storage = memoryStorage()) => {
    const url = new URL(prepareJoinSignIn('https://megagames.example', 'https://megatracker.example/', join, storage, 1000));
    return { url, storage, hash: `#${new URLSearchParams({ mg_state: url.searchParams.get('state')!, ...answer })}` };
  };

  it('asks for a player’s pass and comes back to the same game with it and their name', () => {
    const { url, storage, hash } = trip({ mg_pass: 'pass-1', mg_name: ' Ann ' });
    expect(url.pathname).toBe('/connect/megatracker');
    expect(url.searchParams.get('for')).toBe('player');
    expect(url.search).not.toContain('K7QX');
    // It isn't mistaken for a host's answer, nor kept.
    expect(readSignInReturn(hash, storage, 1000)).toBeNull();
    expect(readJoinReturn(hash, storage, 1000)).toEqual({ draft: join, pass: { pass: 'pass-1', name: 'Ann' }, error: null });
    expect(storage.data.size).toBe(0);
    expect(readJoinReturn(hash, storage, 1000)).toBeNull();
  });

  it('manages without a name on the account, and says why there is no pass', () => {
    const unnamed = trip({ mg_pass: 'p' });
    expect(readJoinReturn(unnamed.hash, unnamed.storage, 1000)?.pass).toEqual({ pass: 'p', name: null });
    const cancelled = trip({ mg_error: 'cancelled' });
    expect(readJoinReturn(cancelled.hash, cancelled.storage, 1000)).toEqual({ draft: join, pass: null, error: 'cancelled' });
    const late = trip({ mg_pass: 'p' });
    expect(readJoinReturn(late.hash, late.storage, 1000 + 31 * 60_000)).toBeNull();
  });
});

describe('game names', () => {
  it('suggests two of Mega Games’ words that fit, and a different one when asked for another', () => {
    let n = 0;
    const seq = () => [0, 0, 0, 0, 0.5, 0.5][n++ % 6];
    const first = suggestGameName(seq);
    expect(first).toBe(`${GAME_NAME_WORDS.adjectives[0]} ${GAME_NAME_WORDS.nouns[0]}`);
    expect(suggestGameName(seq, first)).not.toBe(first);
    for (const a of GAME_NAME_WORDS.adjectives) for (const b of GAME_NAME_WORDS.nouns) expect(`${a} ${b}`.length).toBeLessThanOrEqual(GAME_NAME_MAX);
  });

  it('dates a game by the phone’s own calendar day', () => {
    expect(localDate(new Date(2026, 11, 2, 23, 30))).toBe('2026-12-02');
    expect(localDate(new Date(2027, 0, 9, 0, 5))).toBe('2027-01-09');
  });
});
