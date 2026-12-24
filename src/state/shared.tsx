import type { CreateGameRequest, LiveGame } from '@torontomegaempires/megagames-client';
import { isNewerView, LiveApiError, normalizeCode } from '@torontomegaempires/megagames-client';
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { BLOCKS, buildingIn, nationByName, sameGame, sameTable, seatGame } from '../data';
import type { SeatSnapshot } from '../engine/standings';
import { astMove, checkpointScore, snapshotOf, tableSeats } from '../engine/standings';
import { turnStep } from '../engine/sequence';
import type { GameState } from '../engine/game';
import { newGame, reducer } from '../engine/game';
import type { CreateDraft, GroupPass, JoinReturn, PlayerPass, SignInReturn } from '../shared/connect';
import { readJoinReturn, readSignInReturn } from '../shared/connect';
import { turnSeats } from '../shared/lobby';
import { localDate } from '../shared/gameNames';
import { connectLive } from '../shared/live';
import type { SeatSetup, TableView } from '../shared/megagames';
import { boxOfBlock, client, EDITION, progressOf, seatCap, seatUpdate, toTableView, totalWith, type SeatProgress } from '../shared/megagames';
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
  /**
   * In the lobby. The game starts on this phone once the host starts it, with or without a nation;
   * its saves begin once the seat has one.
   */
  entering?: boolean;
  /** The optional modules to start the game with, from the host's choices. */
  modules?: { buildings: boolean; heritage: boolean };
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
   * Opens a game's lobby with this phone as the host. With a pass from signing in to Mega Games it
   * is recorded in that group. Without `draft.setup` it shares the game this phone is tracking,
   * whose nation and progress are kept.
   */
  create: (draft: CreateDraft, pass: GroupPass | null) => Promise<void>;
  /** Looks up a game to join by its code. */
  find: (code: string) => Promise<TableView>;
  /** Joins without a nation, which is chosen next. A player pass ties the seat to their account. */
  join: (found: TableView, name: string, pass: PlayerPass | null) => Promise<void>;
  /** Chooses this phone's nation, or changes it: in the lobby, or until its turn 1 ends. */
  choose: (nation: string) => Promise<void>;
  /** The host starts the game for everyone in the lobby. */
  startTable: () => Promise<void>;
  /** The host cancels a game that is still in its lobby. */
  cancel: () => Promise<void>;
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

/** Mega Games' answer after signing in to record a game, or to join one (in the address's fragment), removed from the address. */
export function takeSignInReturn(): { create: SignInReturn | null; join: JoinReturn | null } {
  if (!location.hash.includes('mg_state=')) return { create: null, join: null };
  const answer = { create: readSignInReturn(location.hash, storage()), join: readJoinReturn(location.hash, storage()) };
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

/**
 * Whether the game this phone tracks carries on as `nation` at this table: the same game, and in
 * one with two sets of Advances, the same side. Otherwise joining starts a new game.
 */
export function carriesOn(game: GameState | null, table: Pick<TableView, 'block' | 'playerCount'>, nation: string): boolean {
  return !!game && sameGame(seatGame(table.block, table.playerCount, nation), game.block);
}

/** A message for a failed call that a player can act on. */
export function errorText(e: unknown): string {
  if (e instanceof LiveApiError && e.status === 0) return 'Can’t reach Mega Games. Check your connection and try again.';
  if (e instanceof LiveApiError && e.status === 429) return 'Mega Games is busy. Try again in a moment.';
  return e instanceof Error ? e.message : 'Something went wrong. Try again.';
}

/** What a seat sends Mega Games for the game it tracks. */
function seatBody(setup: SeatSetup, from: GameState) {
  const snap = snapshotOf(from);
  return seatUpdate(setup, snap, totalWith(null, 0, setup, snap), progressOf(from));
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

  /** Changes this phone's seat in the same game, keeping what it has seen of the table. */
  const patchSeat = useCallback((change: Partial<Seat>) => {
    if (!seatRef.current) return;
    const s = { ...seatRef.current, ...change };
    setSeatState(s);
    seatRef.current = s;
    write(SEAT_KEY, s);
  }, []);

  /** The seat is gone on the server (removed, or the game no longer exists). */
  // The game this phone is leaving or cancelling: the live update saying so can arrive before the answer.
  const goingFrom = useRef<string | null>(null);
  const lost = useCallback(
    (message: string) => {
      const own = goingFrom.current === seatRef.current?.code;
      setSeat(null);
      if (!own) setNotice(message);
    },
    [setSeat],
  );

  const show = useCallback(
    (g: LiveGame) => {
      const s = seatRef.current;
      if (!s || g.code !== s.code || !isNewerView(latest.current, g)) return;
      if (s.entering && g.status !== 'live') {
        lost(`Game ${s.code} has ended.`);
        return;
      }
      if (![...g.seats, ...(g.waiting ?? [])].some((x) => x.seat === s.seat)) {
        // Ending a game drops whoever never chose a nation.
        lost(g.status !== 'live' ? `Game ${s.code} has ended.` : `You’re no longer in game ${s.code}: the host removed you.`);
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
          lost(out.status === 404 ? `Game ${s.code} no longer exists.` : `You’re no longer in game ${s.code}: the host removed you.`);
          return;
      }
      counts(s);
    },
    [show, refresh, lost, counts],
  );

  const flush = useCallback(async () => {
    const s = seatRef.current;
    if (!s || s.entering || outbox.pending(s) === 0) return;
    setStatus('sending');
    handle(s, await outbox.flush(s));
  }, [outbox, handle]);

  // Starting a new game on this phone leaves the shared one behind. In the lobby there may be no game yet.
  useEffect(() => {
    if (!game && seat && !seat.entering) setSeat(null);
  }, [game, seat, setSeat]);

  const snapshot = game ? JSON.stringify(snapshotOf(game)) : null;
  const progress = game ? JSON.stringify(progressOf(game)) : null;
  const turn = game?.turn;
  // While the game is on, this phone's own row shows what it holds now, even before the server has it.
  const view = useMemo(() => {
    if (!shown) return null;
    const mine = seat && !seat.entering && snapshot && shown.status === 'live' ? { seat: seat.seat, snapshot: JSON.parse(snapshot) as SeatSnapshot, turn } : undefined;
    return toTableView(shown, mine);
  }, [shown, seat, snapshot, turn]);
  const ended = view?.status === 'ended';

  // Out of the lobby: the game has started, so start (or carry on with) it here. Without a nation yet,
  // it starts with the table's cards; choosing one later switches them if need be.
  useEffect(() => {
    if (!seat?.entering || !view || view.code !== seat.code || view.lobby || view.status !== 'active') return;
    const nation = view.standings.find((r) => r.seat === seat.seat)?.nation;
    // Nobody knows yet which box is played: stay in the lobby until the host's nation says.
    if (!nation && view.boxUnknown) return;
    const { playerCount, astMode } = view;
    const block = nation ? seatGame(view.block, playerCount, nation) : view.block;
    const civ = nation ? nationByName(nation)?.id : undefined;
    const carried = nation ? carriesOn(game, view, nation) : !!game && sameTable(view.block, game.block);
    if (carried) dispatch({ type: 'setBuildings', buildings: { civ: civ ?? null } });
    else dispatch({ type: 'start', block, playerCount, buildings: seat.modules?.buildings, heritage: seat.modules?.heritage, civ });
    dispatch({ type: 'setView', view: { ast: astMode } });
    patchSeat({ entering: false, block: carried && game ? game.block : block, playerCount, astMode });
    outbox.start(seat, null);
  }, [seat, view, game, dispatch, patchSeat, outbox]);

  // The server's word on this seat's nation wins, such as when the answer to choosing it was lost.
  useEffect(() => {
    if (!seat || seat.entering || !game || view?.code !== seat.code || view.status !== 'active') return;
    const nation = view.standings.find((r) => r.seat === seat.seat)?.nation;
    const civ = nation && nationByName(nation)?.id;
    if (!civ || civ === game.buildings.civ || !buildingIn(game.block, civ, game.playerCount)) return;
    dispatch({ type: 'setNation', civ });
    const block = seatGame(game.block, game.playerCount, nation);
    if (block !== game.block) patchSeat({ block });
  }, [seat, view, game, dispatch, patchSeat]);

  // The table's turn: start the next one once every seat has ended this one (or the host moved
  // the table on), and catch up with the table after joining late. `turn` on the action keeps a
  // repeated run from moving on twice.
  const step = useMemo(() => {
    if (!game || !seat || seat.entering || !view || view.code !== seat.code || view.status !== 'active') return null;
    return turnStep(turnSeats(view), seat.seat, game.turn, game.ended?.turn === game.turn);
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
    if (!seat || seat.entering || !snapshot || !progress || ended) return;
    // Without a nation there is no seat to save yet; choosing one sends everything so far.
    if (!latest.current?.seats.some((s) => s.seat === seat.seat)) return;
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
      const setup: SeatSetup = { block: from.block, astMode: draft.astMode, playerCount };
      // A game this phone already tracks as a nation keeps it, with its progress; otherwise the host chooses in the lobby.
      const body = !draft.setup && draft.nation ? seatBody(setup, game!) : null;
      const request: CreateGameRequest = {
        edition: EDITION[setup.block],
        ...(BLOCKS[setup.block].combination && { combination: BLOCKS[setup.block].combination }),
        box: boxOfBlock(setup.block),
        astMode: setup.astMode,
        playerCount: seatCap(setup.block, setup.playerCount),
        lobby: true,
        seat: { name: draft.playerName, ...(body && { nation: draft.nation, ...body }) },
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
      const s: Seat = { code: made.game.code, seat: made.seat, token: made.seatToken, creatorToken: made.creatorToken, host: true, ...setup, entering: true };
      if (draft.setup) s.modules = { buildings: draft.setup.buildings, heritage: draft.setup.heritage };
      setSeat(s);
      show(made.game);
      if (pass && !made.game.inGroup) setNotice(`Mega Games made game ${made.game.code} without recording it in ${pass.group.name}.`);
    },
    [game, setSeat, show],
  );

  const find = useCallback(async (code: string) => {
    const g = await client.getGame(normalizeCode(code));
    const v = toTableView(g);
    if (!v) throw new Error(`Game ${g.code} is for ${g.edition.name}, which Megatracker doesn’t track.`);
    return v;
  }, []);

  const join = useCallback(
    async (found: TableView, name: string, pass: PlayerPass | null) => {
      let joined;
      try {
        joined = await client.joinGame(found.code, { name, ...(pass && { playerPass: pass.pass }) });
      } catch (e) {
        if (pass && e instanceof LiveApiError && (e.status === 401 || e.status === 403))
          throw new PassRefused('Your Mega Games sign-in has expired or was already used. Sign in again, or join with just your name.');
        throw e;
      }
      write(NAME_KEY, name);
      setSeat({ code: joined.game.code, seat: joined.seat, token: joined.token, host: false, block: found.block, astMode: found.astMode, playerCount: found.playerCount, entering: true });
      show(joined.game);
    },
    [setSeat, show],
  );

  const choose = useCallback(
    async (nation: string) => {
      const s = seatRef.current;
      const table = latest.current && toTableView(latest.current);
      if (!s || !table) return;
      if (!s.entering) {
        const civ = nationByName(nation)?.id;
        if (!game || !civ) return;
        // Saves still waiting hold the old nation's cards: they go first, or not at all.
        await flush();
        const next = reducer(game, { type: 'setNation', civ });
        const body = seatBody({ block: next.block, playerCount: s.playerCount, astMode: s.astMode }, next);
        const g = await client.chooseNation(s.code, s.seat, s.token, { nation, ...body });
        // Left or removed while the answer was on its way.
        if (seatRef.current?.code !== s.code || seatRef.current.seat !== s.seat) return;
        dispatch({ type: 'setNation', civ });
        patchSeat({ block: next.block });
        if (!outbox.finishing(s)) outbox.start(s, body);
        show(g);
        return;
      }
      // The host's own choices stand; everyone else follows the table's.
      const { playerCount, astMode } = s.host ? s : table;
      const block = seatGame(s.host ? s.block : table.block, playerCount, nation);
      const carried = carriesOn(game, { block, playerCount }, nation);
      const setup: SeatSetup = { block: carried && game ? game.block : block, playerCount, astMode };
      const g = await client.chooseNation(s.code, s.seat, s.token, {
        nation,
        ...seatBody(setup, carried && game ? game : newGame(block, playerCount, s.modules?.buildings, s.modules?.heritage)),
      });
      show(g);
    },
    [game, show, latest, flush, dispatch, patchSeat, outbox],
  );

  const startTable = useCallback(async () => {
    const s = seatRef.current;
    if (s?.creatorToken) show(await client.startGame(s.code, s.creatorToken));
  }, [show]);

  const cancel = useCallback(async () => {
    const s = seatRef.current;
    if (!s?.creatorToken) return;
    goingFrom.current = s.code;
    try {
      await client.abandonGame(s.code, s.creatorToken);
    } catch (e) {
      // Already gone: an earlier try worked.
      if (!(e instanceof LiveApiError && e.status === 404)) throw e;
    } finally {
      goingFrom.current = null;
    }
    setSeat(null);
  }, [setSeat]);

  const leave = useCallback(async () => {
    if (!seat) return;
    if (!seat.host && !ended) {
      goingFrom.current = seat.code;
      try {
        await client.removeSeat(seat.code, seat.seat, seat.token);
      } catch (e) {
        // Already gone (an earlier try worked, or the host removed the seat): nothing to undo.
        if (!(e instanceof LiveApiError && (e.status === 404 || e.status === 403))) throw e;
      } finally {
        goingFrom.current = null;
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
    () => ({ seat, view, status, pending, finishing, live, notice, clearNotice, create, find, join, choose, startTable, cancel, leave, forget, end, remove, refresh, sendNow }),
    [seat, view, status, pending, finishing, live, notice, clearNotice, create, find, join, choose, startTable, cancel, leave, forget, end, remove, refresh, sendNow],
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
