import type { CreateGameRequest, LiveGame } from '@torontomegaempires/megagames-client';
import { isNewerView, LiveApiError, normalizeCode } from '@torontomegaempires/megagames-client';
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { BLOCKS, seatGame } from '../data';
import type { SeatSnapshot } from '../engine/standings';
import { astMove, checkpointScore, snapshotOf, tableSeats } from '../engine/standings';
import { turnStep } from '../engine/sequence';
import { newGame } from '../engine/game';
import type { CreateDraft, GroupPass, SignInReturn } from '../shared/connect';
import { readSignInReturn } from '../shared/connect';
import { localDate } from '../shared/gameNames';
import { connectLive } from '../shared/live';
import type { SeatSetup, TableView } from '../shared/megagames';
import { client, EDITION, progressOf, seatCap, seatUpdate, toTableView, totalWith, type SeatProgress } from '../shared/megagames';
import type { FlushOutcome, OutboxSeat, StorageLike } from '../shared/outbox';
import { Outbox } from '../shared/outbox';
import { useStore } from './store';

const SEAT_KEY = 'megatracker:seat';
/** The last view of the game this phone saw, so standings show (and scores add up) after an offline reload. */
const VIEW_KEY = 'megatracker:seatView';
/** Where seats in games on Megatracker's own server were kept, before Mega Games. */
const OLD_SEAT_KEY = 'megatracker:shared';
const NAME_KEY = 'megatracker:playerName';
/** How long after a change the phone waits before sending, so a run of taps sends once. */
const SEND_DELAY = 800;
const RETRY_DELAY = 10_000;
const POLL_INTERVAL = 8_000;

/** This phone's seat in a shared game. The tokens are what let it save the seat (and, for the host, end the game). */
export interface Seat extends OutboxSeat, SeatSetup {
  host: boolean;
}

/** `waiting`: changes are queued on this phone until the connection is back. */
export type SyncStatus = 'synced' | 'sending' | 'waiting';

interface Shared {
  seat: Seat | null;
  view: TableView | null;
  status: SyncStatus;
  /** Changes (and a pending end of game) queued on this phone. */
  pending: number;
  /** The host ended the game while offline: it ends once the queue is sent. */
  finishing: boolean;
  /** Whether standings arrive live (Ably) rather than by polling. */
  live: boolean;
  /** Something to tell the player, e.g. that the host removed them. */
  notice: string | null;
  clearNotice: () => void;
  /**
   * Creates a game with this phone as the host. With a pass from signing in to Mega Games it is
   * recorded in that group. With `draft.setup` (from the setup screen) the caller starts that game
   * on this phone once this resolves.
   */
  create: (draft: CreateDraft, pass: GroupPass | null) => Promise<void>;
  /** Looks up a game to join by its code. */
  find: (code: string) => Promise<TableView>;
  join: (found: TableView, name: string, nation: string, snapshot: SeatSnapshot, progress?: SeatProgress) => Promise<TableView>;
  /** Leaves the game on the server (players) and forgets it on this phone. */
  leave: () => Promise<void>;
  /** Forgets the game on this phone only. */
  forget: () => void;
  end: () => Promise<void>;
  remove: (seat: number) => Promise<void>;
  refresh: () => Promise<void>;
  /** Tries the queue again now. */
  sendNow: () => void;
}

function storage(): StorageLike | null {
  try {
    return typeof localStorage === 'undefined' ? null : localStorage;
  } catch {
    return null;
  }
}

function read<T>(key: string): T | null {
  try {
    const raw = storage()?.getItem(key);
    return raw ? (JSON.parse(raw) as T) : null;
  } catch {
    return null;
  }
}

function write(key: string, value: unknown) {
  try {
    if (value == null) storage()?.removeItem(key);
    else storage()?.setItem(key, JSON.stringify(value));
  } catch {
    // Storage unavailable: the seat lasts for this session only.
  }
}

/** The code from a join link (?join=CODE), removed from the address so a reload doesn't reopen it. */
export function takeJoinCode(): string | null {
  const url = new URL(location.href);
  const code = url.searchParams.get('join');
  if (!code) return null;
  url.searchParams.delete('join');
  history.replaceState(null, '', url);
  return code;
}

/** The query parameter the mock's pretend sign-in returns with, so the page reloads as it does coming back from Mega Games. */
export const MOCK_SIGNIN_PARAM = 'mocksignin';

/** Mega Games' answer after the host signed in to record a game (in the address's fragment), removed from the address. */
export function takeSignInReturn(): SignInReturn | null {
  if (!location.hash.includes('mg_state=')) return null;
  const answer = readSignInReturn(location.hash, storage());
  const url = new URL(location.href);
  url.hash = '';
  url.searchParams.delete(MOCK_SIGNIN_PARAM);
  history.replaceState(null, '', url);
  return answer;
}

export function savedPlayerName(): string {
  return read<string>(NAME_KEY) ?? '';
}

/** Mega Games turned down the pass from signing in: it expired, or was already used. Sign in again. */
export class PassRefused extends Error {}

/** A message for a failed call that a player can act on. */
export function errorText(e: unknown): string {
  if (e instanceof LiveApiError && e.status === 0) return 'Can’t reach Mega Games. Check your connection and try again.';
  if (e instanceof LiveApiError && e.status === 429) return 'Mega Games is busy. Try again in a moment.';
  return e instanceof Error ? e.message : 'Something went wrong. Try again.';
}

const SharedContext = createContext<Shared | null>(null);

export function SharedProvider({ children }: { children: ReactNode }) {
  const { game, dispatch } = useStore();
  const outbox = useMemo(() => new Outbox(client, storage()), []);
  const [seat, setSeatState] = useState<Seat | null>(() => {
    write(OLD_SEAT_KEY, null);
    return read<Seat>(SEAT_KEY);
  });
  const cached = useRef<LiveGame | null>(seat ? read<LiveGame>(VIEW_KEY) : null);
  /** The newest game the server sent; the standings are scored from it. */
  const [shown, setShown] = useState<LiveGame | null>(() => cached.current);
  const [status, setStatus] = useState<SyncStatus>('synced');
  const [pending, setPending] = useState(() => (seat ? outbox.pending(seat) : 0));
  const [finishing, setFinishing] = useState(() => (seat ? outbox.finishing(seat) : false));
  const [notice, setNotice] = useState<string | null>(null);
  const [live, setLive] = useState(false);
  /** The newest game the server sent: views older than it are ignored, and it scores this phone's saves. */
  const latest = cached;
  const seatRef = useRef(seat);
  seatRef.current = seat;

  const setSeat = useCallback(
    (s: Seat | null) => {
      setSeatState(s);
      seatRef.current = s;
      write(SEAT_KEY, s);
      latest.current = null;
      write(VIEW_KEY, null);
      setShown(null);
      setPending(0);
      setFinishing(false);
      setStatus('synced');
      if (!s) outbox.clear();
    },
    [outbox, latest],
  );

  /** The seat is gone on the server (removed, or the game no longer exists). */
  const lost = useCallback(
    (message: string) => {
      setSeat(null);
      setNotice(message);
    },
    [setSeat],
  );

  const show = useCallback(
    (g: LiveGame) => {
      const s = seatRef.current;
      if (!s || g.code !== s.code || !isNewerView(latest.current, g)) return;
      if (!g.seats.some((x) => x.seat === s.seat)) {
        lost(`You’re no longer in game ${s.code}: the host removed your nation.`);
        return;
      }
      latest.current = g;
      write(VIEW_KEY, g);
      setShown(g);
    },
    [lost, latest],
  );

  const counts = useCallback(
    (s: Seat) => {
      setPending(outbox.pending(s));
      setFinishing(outbox.finishing(s));
    },
    [outbox],
  );

  const refresh = useCallback(async () => {
    const s = seatRef.current;
    if (!s) return;
    try {
      show(await client.getGame(s.code));
    } catch (e) {
      if (e instanceof LiveApiError && e.status === 404) lost(`Game ${s.code} no longer exists.`);
    }
  }, [show, lost]);

  const [retry, setRetry] = useState(0);
  const handle = useCallback(
    (s: Seat, out: FlushOutcome) => {
      if (seatRef.current !== s) return;
      switch (out.kind) {
        case 'sent':
          if (out.game) show(out.game);
          if (out.finishRefused && latest.current?.inGroup)
            setNotice(
              `Mega Games won’t let this phone end game ${s.code}: it was added to ${latest.current.group?.name ?? 'a group'} after it started. A recorder for the group can end it on Mega Games.`,
            );
          else if (out.refused) setNotice(`Mega Games didn’t accept a change: ${out.refused}`);
          setStatus('synced');
          break;
        case 'waiting':
          setStatus('waiting');
          setTimeout(() => setRetry((n) => n + 1), out.error.retryAfter ? out.error.retryAfter * 1000 : RETRY_DELAY);
          break;
        case 'ended':
          if (out.game) show(out.game);
          else void refresh();
          if (out.dropped > 0) setNotice('The game ended before your last changes were sent, so they weren’t added.');
          setStatus('synced');
          break;
        case 'lost':
          lost(out.status === 404 ? `Game ${s.code} no longer exists.` : `You’re no longer in game ${s.code}: the host removed your nation.`);
          return;
      }
      counts(s);
    },
    [show, refresh, lost, counts],
  );

  const flush = useCallback(async () => {
    const s = seatRef.current;
    if (!s || outbox.pending(s) === 0) return;
    setStatus('sending');
    handle(s, await outbox.flush(s));
  }, [outbox, handle]);

  // Starting a new game on this phone leaves the shared one behind.
  useEffect(() => {
    if (!game && seat) setSeat(null);
  }, [game, seat, setSeat]);

  const snapshot = game ? JSON.stringify(snapshotOf(game)) : null;
  const progress = game ? JSON.stringify(progressOf(game)) : null;
  const turn = game?.turn;
  // While the game is on, this phone's own row shows what it holds now, even before the server has it.
  const view = useMemo(() => {
    if (!shown) return null;
    const mine = seat && snapshot && shown.status === 'live' ? { seat: seat.seat, snapshot: JSON.parse(snapshot) as SeatSnapshot, turn } : undefined;
    return toTableView(shown, mine);
  }, [shown, seat, snapshot, turn]);
  const ended = view?.status === 'ended';

  // The table's turn: start the next one once every seat has ended this one (or the host moved
  // the table on), and catch up with the table after joining late. `turn` on the action keeps a
  // repeated run from moving on twice.
  const step = useMemo(() => {
    if (!game || !seat || !view || view.code !== seat.code || view.status !== 'active') return null;
    return turnStep(view.standings, seat.seat, game.turn, game.ended?.turn === game.turn);
  }, [game, seat, view]);
  useEffect(() => {
    if (!game || !seat || !view || !step) return;
    if (step.kind === 'catchUp') {
      dispatch({ type: 'setTurn', turn: step.turn });
    } else if (step.kind === 'advance') {
      const waiting = game.ended?.turn === game.turn ? game.ended : null;
      if (waiting) {
        dispatch({ type: 'endTurn', astPosition: waiting.astPosition, score: waiting.score, at: waiting.at, turn: game.turn });
      } else {
        // The host moved the table on before this player ended: the marker moves as the rules say.
        const nation = view.standings.find((r) => r.seat === seat.seat)?.nation;
        const move = astMove(game, view.astMode, nation);
        const score = checkpointScore(game, view.astMode, move.to, tableSeats(view, seat.seat));
        dispatch({ type: 'endTurn', astPosition: move.to, score, at: new Date().toISOString(), turn: game.turn });
      }
    }
  }, [step, game, seat, view, dispatch]);

  // Queue a save of this seat whenever its score could have changed: a change on this phone, or a
  // new view (another player reaching the Late Iron Age changes the solo bonus). The save is
  // stored before it is sent, so it survives a reload; it goes out shortly after.
  useEffect(() => {
    if (!seat || !snapshot || !progress || ended) return;
    const snap = JSON.parse(snapshot) as SeatSnapshot;
    const body = seatUpdate(seat, snap, totalWith(latest.current, seat.seat, seat, snap), JSON.parse(progress) as SeatProgress);
    if (!outbox.saveSeat(seat, body)) return;
    counts(seat);
    const timer = setTimeout(() => void flush(), SEND_DELAY);
    return () => clearTimeout(timer);
  }, [seat, snapshot, progress, ended, view, outbox, counts, flush, latest]);

  // Send what is waiting: on opening the app (a reload keeps the queue), after a failed try, and
  // when the phone says it is back online.
  useEffect(() => {
    if (!seat) return;
    void flush();
  }, [seat, retry, flush]);
  useEffect(() => {
    const online = () => void flush();
    window.addEventListener('online', online);
    return () => window.removeEventListener('online', online);
  }, [flush]);

  const create = useCallback(
    async (draft: CreateDraft, pass: GroupPass | null) => {
      const from = draft.setup ?? game;
      if (!from) return;
      const playerCount = draft.playerCount ?? from.playerCount;
      // In a game with two sets of Advances, the nation picked says which this seat holds.
      const block = draft.setup ? seatGame(draft.setup.block, playerCount, draft.nation) : from.block;
      const setup: SeatSetup = { block, astMode: draft.astMode, playerCount };
      const from_ = draft.setup ? newGame(block, playerCount) : game!;
      const snap = snapshotOf(from_);
      const body = seatUpdate(setup, snap, totalWith(null, 0, setup, snap), progressOf(from_));
      const request: CreateGameRequest = {
        edition: EDITION[setup.block],
        ...(BLOCKS[setup.block].combination && { combination: BLOCKS[setup.block].combination }),
        playerCount: seatCap(setup.block, setup.playerCount),
        seat: { name: draft.playerName, nation: draft.nation, ...body },
        name: draft.gameName,
        playedOn: localDate(),
        isPublic: draft.isPublic,
      };
      if (pass) request.groupGrant = pass.grant;
      let made;
      try {
        made = await client.createGame(request);
      } catch (e) {
        if (pass && e instanceof LiveApiError && (e.status === 401 || e.status === 403))
          throw new PassRefused('Your Mega Games sign-in has expired or was already used. Sign in again to record the game in a group.');
        throw e;
      }
      if (made.seat === undefined || !made.seatToken) throw new Error('Mega Games made the game without your seat. Try again.');
      write(NAME_KEY, draft.playerName);
      const s: Seat = { code: made.game.code, seat: made.seat, token: made.seatToken, creatorToken: made.creatorToken, host: true, ...setup };
      setSeat(s);
      outbox.start(s, body);
      show(made.game);
      if (pass && !made.game.inGroup) setNotice(`Mega Games made game ${made.game.code} without recording it in ${pass.group.name}.`);
    },
    [game, setSeat, show, outbox],
  );

  const find = useCallback(async (code: string) => {
    const g = await client.getGame(normalizeCode(code));
    const v = toTableView(g);
    if (!v) throw new Error(`Game ${g.code} is for ${g.edition.name}, which Megatracker doesn’t track.`);
    return v;
  }, []);

  const join = useCallback(
    async (found: TableView, name: string, nation: string, snap: SeatSnapshot, progress?: SeatProgress) => {
      const setup: SeatSetup = { block: seatGame(found.block, found.playerCount, nation), astMode: found.astMode, playerCount: found.playerCount };
      const body = seatUpdate(setup, snap, totalWith(null, 0, setup, snap), progress);
      const joined = await client.joinGame(found.code, { name, nation, ...body });
      write(NAME_KEY, name);
      const s: Seat = { code: joined.game.code, seat: joined.seat, token: joined.token, host: false, ...setup };
      setSeat(s);
      outbox.start(s, body);
      show(joined.game);
      return toTableView(joined.game) ?? found;
    },
    [setSeat, show, outbox],
  );

  const leave = useCallback(async () => {
    if (!seat) return;
    if (!seat.host && !ended) {
      try {
        await client.removeSeat(seat.code, seat.seat, seat.token);
      } catch (e) {
        // Already gone (an earlier try worked, or the host removed the seat): nothing to undo.
        if (!(e instanceof LiveApiError && (e.status === 404 || e.status === 403))) throw e;
      }
    }
    setSeat(null);
  }, [seat, ended, setSeat]);

  const end = useCallback(async () => {
    if (!seat?.host) return;
    outbox.finish(seat);
    counts(seat);
    await flush();
  }, [seat, outbox, counts, flush]);

  const remove = useCallback(
    async (seatNo: number) => {
      if (!seat?.creatorToken) return;
      show(await client.removeSeat(seat.code, seatNo, seat.creatorToken));
    },
    [seat, show],
  );

  // Live standings over Ably while the game is on. Without it (not set up, or blocked), polling carries on.
  const code = seat?.code ?? null;
  const handlers = useRef({ show, lost, refresh, flush });
  handlers.current = { show, lost, refresh, flush };
  useEffect(() => {
    if (!code || ended) return;
    let closed = false;
    let close = () => {};
    void connectLive(code, {
      onMessage: (m) => {
        if (m.kind === 'abandoned') handlers.current.lost(`The host cancelled game ${code}.`);
        else handlers.current.show(m.game);
      },
      onConnected: (connected) => {
        setLive(connected);
        // Catch up on anything missed while the connection was down, and send what is waiting.
        if (connected) {
          void handlers.current.refresh();
          void handlers.current.flush();
        }
      },
    }).then((stop) => {
      if (closed) stop();
      else close = stop;
    });
    return () => {
      closed = true;
      close();
      setLive(false);
    };
  }, [code, ended]);

  const forget = useCallback(() => setSeat(null), [setSeat]);
  const clearNotice = useCallback(() => setNotice(null), []);
  const sendNow = useCallback(() => void flush(), [flush]);

  const value = useMemo(
    () => ({ seat, view, status, pending, finishing, live, notice, clearNotice, create, find, join, leave, forget, end, remove, refresh, sendNow }),
    [seat, view, status, pending, finishing, live, notice, clearNotice, create, find, join, leave, forget, end, remove, refresh, sendNow],
  );
  return <SharedContext.Provider value={value}>{children}</SharedContext.Provider>;
}

export function useShared(): Shared {
  const s = useContext(SharedContext);
  if (!s) throw new Error('useShared outside SharedProvider');
  return s;
}

/** Keeps the standings fresh while a screen showing them is open and the page is visible. */
export function useStandingsPolling(active: boolean) {
  const { seat, view, live, refresh } = useShared();
  const refreshRef = useRef(refresh);
  refreshRef.current = refresh;
  const ended = view?.status === 'ended';
  useEffect(() => {
    if (!active || !seat) return;
    const tick = () => {
      if (document.visibilityState === 'visible') void refreshRef.current();
    };
    tick();
    if (ended || live) return;
    const timer = setInterval(tick, POLL_INTERVAL);
    document.addEventListener('visibilitychange', tick);
    return () => {
      clearInterval(timer);
      document.removeEventListener('visibilitychange', tick);
    };
  }, [active, seat, ended, live]);
}
