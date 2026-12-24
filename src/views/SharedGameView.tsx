import { useId, useState } from 'react';
import type { SpecialBuilding } from '../data';
import { BLOCKS, buildingById, exactCounts, nationByName, nationsByAst, nationsIn, playerCountRange, sameGame, seatGame } from '../data';
import type { GameState } from '../engine/game';
import { newGame, playerCountLabel, tableCountLabel } from '../engine/game';
import type { SharedAstMode } from '../engine/standings';
import { snapshotOf } from '../engine/standings';
import { Icon } from '../components/Icon';
import { Sheet } from '../components/Sheet';
import { NationList, NationSwatch, Segmented } from '../components/ui';
import { CODE_LENGTH, CONNECT_FRAGMENT, CONNECT_QUERY, GAME_NAME_MAX, NAME_MAX, normalizeCode } from '@torontomegaempires/megagames-client';
import type { CreateDraft, GroupPass, NewGameSetup, SignInReturn } from '../shared/connect';
import { prepareSignIn, signInErrorText } from '../shared/connect';
import { suggestGameName } from '../shared/gameNames';
import type { StandingView, TableView } from '../shared/megagames';
import { claimUrl, gamePageUrl, GROUP_SIGNIN, progressOf, SITE_URL, USE_MOCK } from '../shared/megagames';
import { errorText, MOCK_SIGNIN_PARAM, PassRefused, savedPlayerName, useShared, useStandingsPolling } from '../state/shared';
import { useGame, useStore } from '../state/store';
import { movementOrder, turnStep } from '../engine/sequence';
import { EndTurnButton } from './BoardFields';

const astLabel = (m: SharedAstMode) => (m === 'basic' ? 'Basic A.S.T.' : 'Expert A.S.T.');

/** The Game tab: create or join a shared game, then the table's standings. */
export function SharedGameView({
  joinCode,
  onJoinHandled,
  signIn,
  onSignInHandled,
  onEndTurn,
}: {
  onEndTurn: () => void;
  joinCode: string | null;
  onJoinHandled: () => void;
  signIn: SignInReturn | null;
  onSignInHandled: () => void;
}) {
  const { seat, view, notice, clearNotice } = useShared();
  const [sheet, setSheet] = useState<null | 'create' | 'join'>(seat ? null : signIn ? 'create' : joinCode ? 'join' : null);
  useStandingsPolling(true);

  const close = () => {
    setSheet(null);
    onJoinHandled();
    onSignInHandled();
  };

  return (
    <>
      {notice && (
        <div className="notice notice-accent" role="status">
          <span className="grow">{notice}</span>
          <button type="button" className="btn btn-quiet" onClick={clearNotice}>
            OK
          </button>
        </div>
      )}
      {seat ? (
        view ? (
          <Standings view={view} onEndTurn={onEndTurn} />
        ) : (
          <p className="empty">Loading game {seat.code}…</p>
        )
      ) : (
        <>
          <div className="page-head">
            <h2>Game</h2>
          </div>
          <p className="goal-intro muted">
            Share your score with the table. One player creates a game and reads out its code; everyone else joins with it. Each
            phone then shows every nation’s score, rank and A.S.T. era as the game goes on.
          </p>
          <div className="panel shared-me">
            <EndTurnButton onClick={onEndTurn} />
          </div>
          <div className="shared-actions">
            <button type="button" className="btn btn-primary btn-block" onClick={() => setSheet('create')}>
              Create a shared game
            </button>
            <button type="button" className="btn btn-block" onClick={() => setSheet('join')}>
              Join with a code
            </button>
          </div>
        </>
      )}
      {sheet === 'create' && <CreateSheet setup={null} signIn={signIn} onClose={close} />}
      {sheet === 'join' && <JoinSheet initialCode={joinCode ?? ''} onClose={close} />}
    </>
  );
}

function Standings({ view, onEndTurn }: { view: TableView; onEndTurn: () => void }) {
  const { game } = useGame();
  const { seat, status, pending, finishing, live, leave, end, remove, forget, sendNow } = useShared();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const ended = view.status === 'ended';
  const isHost = !!seat?.host;
  const pageUrl = gamePageUrl(view);

  const act = async (fn: () => Promise<void>) => {
    setBusy(true);
    setError(null);
    try {
      await fn();
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  };

  // The furthest turn any phone at the table has reached; a seat on an earlier one is marked behind.
  const tableTurn = Math.max(0, ...view.standings.map((r) => r.turn ?? 0));
  return (
    <>
      <div className="page-head">
        <h2>{ended ? 'Final standings' : 'Game'}</h2>
        <ShareCode code={view.code} />
      </div>
      {view.name && <p className="shared-name">{view.name}</p>}
      <p className="shared-meta muted">
        {BLOCKS[view.block].name} · {tableCountLabel(view.block, view.playerCount)} players · {astLabel(view.astMode)}
        {view.playedOn && ` · ${playedLabel(view.playedOn)}`}
        {!sameTable(view.block, game.block) && ` · This phone is tracking ${BLOCKS[game.block].name}`}
      </p>
      <RecordLine view={view} />

      {!ended && (
        <div className="panel shared-me">
          <SyncLine status={status} pending={pending} finishing={finishing} live={live} onRetry={sendNow} />
          <TableTurn view={view} host={isHost} onEndTurn={onEndTurn} />
        </div>
      )}

      {!ended && <MovementOrder standings={view.standings} />}

      <h3 className="list-title standings-title">Standings</h3>
      <ol className="standings" aria-label="Standings">
        {view.standings.map((s) => (
          <StandingRow
            key={s.seat}
            row={s}
            mine={s.seat === seat?.seat}
            behind={!ended && s.turn !== null && s.turn < tableTurn}
            onRemove={
              isHost && !ended && !s.host
                ? () => {
                    if (window.confirm(`Remove ${s.nation} (${s.name}) from the game?`)) void act(() => remove(s.seat));
                  }
                : undefined
            }
          />
        ))}
      </ol>
      <p className="muted shared-formula">Score: Advance VP + cities + 5 per A.S.T. space moved + special-building VP + 5 for reaching the Late Iron Age alone{BLOCKS[view.block].combination && view.playerCount >= 12 && (view.playerCount >= 21 ? ' (or two or three players, each from a different trade block)' : ' (or two players, one from each trade block)')}.</p>

      {error && (
        <p className="shared-error" role="alert">
          {error}
        </p>
      )}
      <div className="shared-actions">
        {ended ? (
          <>
            {pageUrl && (
              <a className="btn btn-block" href={pageUrl} target="_blank" rel="noreferrer">
                See the game on Mega Games
              </a>
            )}
            {isHost && !view.group && seat?.creatorToken && (
              <a className="btn btn-block" href={claimUrl(view.code, seat.creatorToken)} target="_blank" rel="noreferrer">
                Add it to a group’s records
              </a>
            )}
            <button type="button" className="btn btn-block" onClick={forget}>
              Close this game
            </button>
          </>
        ) : isHost ? (
          <button
            type="button"
            className="btn btn-block btn-danger"
            disabled={busy || finishing}
            onClick={() => {
              if (
                window.confirm(
                  `End the game for everyone? The final standings are saved${view.group ? ` in ${view.group.name}’s records` : ''} and no one can change their score after this.`,
                )
              )
                void act(end);
            }}
          >
            End the game
          </button>
        ) : (
          <button
            type="button"
            className="btn btn-quiet btn-danger btn-block"
            disabled={busy}
            onClick={() => {
              if (window.confirm(`Leave game ${view.code}? Your nation is removed from the standings. Your own tracking stays on this phone.`))
                void act(leave);
            }}
          >
            Leave the game
          </button>
        )}
      </div>
    </>
  );
}

/** "Played 2 Dec 2026" from YYYY-MM-DD, read as a calendar day (no time zone shift). */
function playedLabel(date: string): string {
  const [y, m, d] = date.split('-').map(Number);
  if (!y || !m || !d) return date;
  return `Played ${new Date(y, m - 1, d).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' })}`;
}

/** Where the game is recorded on Mega Games, and who can see it there. */
function RecordLine({ view }: { view: TableView }) {
  if (!view.group && view.isPublic === null) return null;
  const where = view.group ? `Recorded in ${view.group.name}` : 'Not recorded in a group';
  const who = view.isPublic === null ? '' : view.isPublic ? ' · Public on Mega Games' : ' · Private: unlisted on Mega Games';
  return (
    <p className="shared-record muted">
      {where}
      {who}
    </p>
  );
}

/** Whether this phone's changes have reached Mega Games, or how many are waiting on the phone. */
function SyncLine({
  status,
  pending,
  finishing,
  live,
  onRetry,
}: {
  status: 'synced' | 'sending' | 'waiting';
  pending: number;
  finishing: boolean;
  live: boolean;
  onRetry: () => void;
}) {
  const changes = pending - (finishing ? 1 : 0);
  if (status === 'waiting') {
    const queued = changes === 1 ? 'Your latest change is' : changes > 1 ? `${changes} changes are` : null;
    return (
      <div className="shared-sync is-offline" role="status">
        <span className="grow">
          {queued ? `Offline. ${queued} saved on this phone and will be sent in order when the connection is back.` : 'Offline.'}
          {finishing && ' The game ends once this phone reaches Mega Games.'}
        </span>
        <button type="button" className="btn btn-quiet" onClick={onRetry}>
          Try now
        </button>
      </div>
    );
  }
  return (
    <p className="shared-sync" role="status">
      {status === 'sending' || pending > 0
        ? 'Sending your score…'
        : live
          ? 'Your score is shared. Standings update live.'
          : 'Your score is shared. Standings refresh every few seconds.'}
    </p>
  );
}

/**
 * Ending the turn at a shared table: End turn, then who the table is waiting for, with Undo
 * until everyone has ended. The host can start the next turn without waiting, once they've ended.
 */
function TableTurn({ view, host, onEndTurn }: { view: TableView; host: boolean; onEndTurn: () => void }) {
  const { game, dispatch } = useGame();
  const { seat } = useShared();
  const endedHere = game.ended?.turn === game.turn;
  if (!endedHere || !seat) return <EndTurnButton onClick={onEndTurn} />;
  const step = turnStep(view.standings, seat.seat, game.turn, true);
  const waiting = step.kind === 'wait' ? step.waiting : [];
  return (
    <div className="table-turn">
      <div className="field turn-row is-done">
        <label>
          Turn {game.turn} ended
          <span className="hint">{waiting.length ? `Waiting for ${waiting.map((r) => r.nation).join(', ')}` : 'Starting the next turn…'}</span>
        </label>
        <button type="button" className="btn btn-quiet" onClick={() => dispatch({ type: 'undoEnded' })}>
          Undo
        </button>
      </div>
      {host && waiting.length > 0 && (
        <button type="button" className="btn btn-block" onClick={() => dispatch({ type: 'moveTableOn', turn: game.turn })}>
          Start turn {game.turn + 1} without {waiting.length === 1 ? waiting[0].nation : `${waiting.length} players`}
        </button>
      )}
    </div>
  );
}

/**
 * The order of movement from the latest census any phone has taken: largest first, holders of
 * Military or Military Strategy after everyone else. Seats that haven't counted for that turn are
 * listed apart, as their place isn't known yet.
 */
function MovementOrder({ standings }: { standings: StandingView[] }) {
  const censusTurn = Math.max(0, ...standings.map((s) => s.census?.turn ?? 0));
  if (!censusTurn) return null;
  const { order, uncounted } = movementOrder(
    standings.map((s) => ({ ...s, id: String(s.seat), census: s.census?.turn === censusTurn ? s.census.count : null })),
  );
  return (
    <section className="panel movement" aria-label={`Order of movement, turn ${censusTurn}`}>
      <h3 className="list-title">Movement order · turn {censusTurn}</h3>
      <p className="muted movement-note">By census: most tokens on the map moves first.</p>
      <ol className="movement-order">
        {order.map((s) => (
          <li key={s.seat}>
            <NationSwatch nation={s.nation} />
            <span>{s.nation}</span>
            <span className="num movement-census">{s.census}</span>
            {s.movesLast && <span className="movement-last">Military</span>}
          </li>
        ))}
      </ol>
      {uncounted.length > 0 && <p className="muted movement-waiting">Not counted yet: {uncounted.map((s) => s.nation).join(', ')}</p>}
    </section>
  );
}

function StandingRow({ row, mine, behind, onRemove }: { row: StandingView; mine: boolean; behind: boolean; onRemove?: () => void }) {
  const s = row.score;
  const parts = [`Advances ${s.advanceVP}`, `Cities ${s.cities}`, `A.S.T. ${s.astPosition} (+${s.astVP})`];
  if (s.buildingVP) parts.push(`Buildings ${s.buildingVP}`);
  return (
    <li className={`standing${mine ? ' is-mine' : ''}`}>
      <span className="standing-rank num" aria-label={`Rank ${row.rank}`}>
        {row.rank}
      </span>
      <div className="standing-main">
        <div className="standing-title">
          <span className="standing-nation">
            <NationSwatch nation={row.nation} />
            {row.nation}
          </span>
          <span className="standing-era" title={s.age.name}>
            {s.age.abbr}
          </span>
          {s.soloAstBonus > 0 && <span className="standing-bonus">Solo A.S.T. +{s.soloAstBonus}</span>}
        </div>
        <div className="standing-meta">
          {row.name}
          {mine && ' (you)'}
          {row.host && ' · host'}
          {row.turn !== null && (
            <>
              {' · '}
              <span className={behind ? 'standing-turn is-behind' : 'standing-turn'}>
                Turn {row.turn}
                {row.ended === row.turn ? ', ended' : behind && ', behind'}
              </span>
            </>
          )}
        </div>
        <div className="standing-meta">{parts.join(' · ')}</div>
      </div>
      <span className="standing-score num" aria-label={`${s.total} points`}>
        {s.total}
      </span>
      {onRemove && (
        <button type="button" className="icon-btn standing-remove" aria-label={`Remove ${row.nation}`} onClick={onRemove}>
          <Icon name="close" />
        </button>
      )}
    </li>
  );
}

function ShareCode({ code }: { code: string }) {
  const [copied, setCopied] = useState(false);
  const link = `${location.origin}/?join=${code}`;
  return (
    <button
      type="button"
      className="share-code"
      aria-label={`Game code ${code.split('').join(' ')}. Share a link to join`}
      onClick={async () => {
        try {
          if (navigator.share) await navigator.share({ title: 'Join my Megatracker game', text: `Game code ${code}`, url: link });
          else {
            await navigator.clipboard.writeText(link);
            setCopied(true);
            setTimeout(() => setCopied(false), 2000);
          }
        } catch {
          // Share cancelled or clipboard blocked: the code is on screen to read out.
        }
      }}
    >
      <span className="share-code-label">{copied ? 'Link copied' : 'Code'}</span>
      <span className="share-code-value">{code}</span>
    </button>
  );
}

/** Whether two games can be at one table: the same game, or the two sides of one. */
const sameTable = (a: GameState['block'], b: GameState['block']) => sameGame(BLOCKS[a].sides?.we ?? a, BLOCKS[b].sides?.we ?? b);

/** The nations of this game still free to pick, in A.S.T. order: those no one at the table has taken. */
export function freeNations(block: GameState['block'], playerCount: number, taken: string[]): SpecialBuilding[] {
  const takenIds = new Set(taken.map((t) => nationByName(t)?.id ?? t.trim().toLowerCase()));
  return nationsByAst(nationsIn(block, playerCount)).filter((n) => !takenIds.has(n.id) && !takenIds.has(n.civ.toLowerCase()));
}

function PlayerFields({
  name,
  nation,
  setName,
  setNation,
  nations,
  taken,
  players = [],
}: {
  name: string;
  nation: string;
  setName: (v: string) => void;
  setNation: (v: string) => void;
  /** The nations free to pick. */
  nations: SpecialBuilding[];
  taken: string[];
  /** Names from the host's group to pick from, in place of typing. */
  players?: string[];
}) {
  const id = useId();
  const selected = nations.find((n) => n.civ === nation)?.id;
  return (
    <>
      <div className="field stack">
        <label htmlFor={`${id}-name`}>Your name</label>
        {players.length > 0 && (
          <div className="chips" role="group" aria-label="Players in your group">
            {players.map((p) => (
              <button key={p} type="button" className="chip" aria-pressed={p === name.trim()} onClick={() => setName(p)}>
                {p}
              </button>
            ))}
          </div>
        )}
        <input id={`${id}-name`} value={name} maxLength={NAME_MAX} autoComplete="nickname" onChange={(e) => setName(e.target.value)} />
      </div>
      <div className="field stack">
        <label>Your nation</label>
        {nations.length > 0 ? (
          <NationList nations={nations} selected={selected} onPick={(n) => setNation(n.civ)} label="Your nation" />
        ) : (
          <p className="hint">Every nation in this game has been taken.</p>
        )}
        {taken.length > 0 && <span className="hint">Already playing: {taken.join(', ')}</span>}
      </div>
    </>
  );
}

function defaultNation(game: GameState | null): string {
  const civ = game?.buildings.civ;
  return civ ? (buildingById(civ)?.civ ?? '') : '';
}

/**
 * Create a shared game, with this phone as the host. From the Game tab it shares the game this
 * phone is tracking; from the setup screen (`setup`) it starts that game once created. Signing in
 * to Mega Games leaves the page: the choices wait in storage and the sheet reopens with `signIn`.
 */
export function CreateSheet({
  setup: setupProp,
  signIn,
  onCreated,
  onClose,
}: {
  setup: NewGameSetup | null;
  signIn: SignInReturn | null;
  onCreated?: () => void;
  onClose: () => void;
}) {
  const { game, dispatch } = useStore();
  const { create } = useShared();
  const draft0 = signIn?.draft;
  const setup = draft0 ? draft0.setup : setupProp;
  const block = setup?.block ?? game?.block;
  const playerCount = setup?.playerCount ?? game?.playerCount;
  const [name, setName] = useState(() => draft0?.playerName ?? savedPlayerName());
  const [nation, setNation] = useState(() => draft0?.nation ?? setupProp?.nation ?? defaultNation(game));
  const [astMode, setAstMode] = useState<SharedAstMode>(() => draft0?.astMode ?? (game?.view.ast === 'expert' ? 'expert' : 'basic'));
  const [gameName, setGameName] = useState(() => draft0?.gameName ?? suggestGameName());
  const [isPublic, setIsPublic] = useState(() => draft0?.isPublic ?? false);
  // Mega Empires' ranges don't say which block a few nations are in: only the exact count does.
  const counts = block && playerCount !== undefined ? exactCounts(block, playerCount) : [];
  const [exact, setExact] = useState<number | null>(() => draft0?.playerCount ?? (playerCount !== undefined && counts.indexOf(playerCount) > 0 ? playerCount : null));
  const [pass, setPass] = useState<GroupPass | null>(() => signIn?.pass ?? null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(() => (signIn?.error ? signInErrorText(signIn.error) : null));
  const gameNameId = useId();
  if (!block || playerCount === undefined) return null;

  // Sharing the game this phone tracks, only nations with the Advances it holds make sense.
  const nations = freeNations(block, playerCount, []).filter((n) => setup || seatGame(block, playerCount, n.civ) === block);
  const picked = nations.some((n) => n.civ === nation) ? nation : '';
  const draft = (): CreateDraft => ({ playerName: name.trim(), nation: picked, astMode, gameName: gameName.trim(), isPublic, setup, ...(exact !== null && { playerCount: exact }) });
  const ready = !!name.trim() && !!picked && !!gameName.trim() && (counts.length === 0 || exact !== null);

  const signInNow = () => {
    let store: Storage | null = null;
    try {
      store = localStorage;
    } catch {
      store = null;
    }
    if (!store) {
      setError('This browser won’t keep your choices while you sign in. Create the game without a group.');
      return;
    }
    setBusy(true);
    const returnTo = `${location.origin}/`;
    const url = prepareSignIn(SITE_URL, returnTo, draft(), store);
    if (USE_MOCK) {
      // No Mega Games to sign in to: come straight back with a pretend pass for a pretend group.
      const state = new URL(url).searchParams.get(CONNECT_QUERY.state)!;
      const answer = new URLSearchParams({
        [CONNECT_FRAGMENT.state]: state,
        [CONNECT_FRAGMENT.grant]: 'mock',
        [CONNECT_FRAGMENT.group]: 'toronto',
        [CONNECT_FRAGMENT.groupName]: 'Toronto Mega Empires',
      });
      for (const p of ['Ann', 'Bo', 'Cy']) answer.append(CONNECT_FRAGMENT.player, p);
      location.assign(`${returnTo}?${MOCK_SIGNIN_PARAM}=1#${answer}`);
    } else location.assign(url);
  };

  const submit = async () => {
    setBusy(true);
    setError(null);
    try {
      await create(draft(), pass);
      if (setup) dispatch({ type: 'start', block: seatGame(setup.block, exact ?? setup.playerCount, picked), playerCount: exact ?? setup.playerCount, buildings: setup.buildings, heritage: setup.heritage });
      dispatch({ type: 'setView', view: { ast: astMode } });
      onCreated?.();
      onClose();
    } catch (e) {
      if (e instanceof PassRefused) setPass(null);
      setError(errorText(e));
      setBusy(false);
    }
  };

  return (
    <Sheet
      title="Create a shared game"
      subtitle={`${BLOCKS[block].name} · ${playerCountLabel(block, playerCount)} players`}
      onClose={onClose}
      footer={
        <button type="button" className="btn btn-primary" disabled={busy || !ready} onClick={submit}>
          {pass ? `Create in ${pass.group.name}` : 'Create'}
        </button>
      }
    >
      <form
        onSubmit={(e) => {
          e.preventDefault();
          if (ready) void submit();
        }}
      >
        <div className="field stack">
          <label htmlFor={gameNameId}>Game name</label>
          <div className="input-row">
            <input id={gameNameId} value={gameName} maxLength={GAME_NAME_MAX} autoComplete="off" onChange={(e) => setGameName(e.target.value)} />
            <button type="button" className="btn btn-quiet" onClick={() => setGameName((n) => suggestGameName(Math.random, n))}>
              Another
            </button>
          </div>
          <span className="hint">How the game is listed on Mega Games, with today’s date.</span>
        </div>
        {counts.length > 0 && (
          <div className="field stack">
            <label>Exactly how many players?</label>
            <Segmented label="Exact player count" columns={Math.min(counts.length, 5)} value={exact ?? -1} onChange={setExact} options={counts.map((n) => ({ value: n, label: String(n) }))} />
            <span className="hint">It decides which block some nations belong to.</span>
          </div>
        )}
        {GROUP_SIGNIN && (
          <div className="field stack">
            <label>Group records</label>
            {pass ? (
              <div className="shared-group">
                <span className="grow">
                  Recorded in <strong>{pass.group.name}</strong>
                </span>
                <button type="button" className="btn btn-quiet" disabled={busy} onClick={() => setPass(null)}>
                  Don’t record
                </button>
              </div>
            ) : (
              <>
                <button type="button" className="btn btn-block" disabled={busy} onClick={signInNow}>
                  Sign in to Mega Games
                </button>
                <span className="hint">Sign in to record the result in your group and pick yourself from its players. Without it, the game isn’t recorded in any group.</span>
              </>
            )}
          </div>
        )}
        <PlayerFields name={name} nation={picked} setName={setName} setNation={setNation} nations={nations} taken={[]} players={pass?.players} />
        <div className="field stack">
          <label>A.S.T. for everyone’s era</label>
          <Segmented<SharedAstMode>
            label="A.S.T."
            value={astMode}
            onChange={setAstMode}
            options={[
              { value: 'basic', label: 'Basic' },
              { value: 'expert', label: 'Expert' },
            ]}
          />
        </div>
        <div className="field stack">
          <label>On Mega Games</label>
          <Segmented<'private' | 'public'>
            label="Visibility on Mega Games"
            value={isPublic ? 'public' : 'private'}
            onChange={(v) => setIsPublic(v === 'public')}
            options={[
              { value: 'private', label: 'Private' },
              { value: 'public', label: 'Public' },
            ]}
          />
          <span className="hint">
            {isPublic
              ? 'Listed on Mega Games for anyone to see.'
              : pass
                ? `Unlisted: only ${pass.group.name}’s members and players with the code can see it.`
                : 'Unlisted: only players with the code can see it.'}
          </span>
        </div>
        {error && (
          <p className="shared-error" role="alert">
            {error}
          </p>
        )}
        <button type="submit" hidden />
      </form>
    </Sheet>
  );
}

/** Join a game by its code. Used on the Game tab and on the setup screen (where there is no game yet). */
export function JoinSheet({ initialCode, onJoined, onClose }: { initialCode: string; onJoined?: () => void; onClose: () => void }) {
  const { game, dispatch } = useStore();
  const { find: findGame, join } = useShared();
  const [code, setCode] = useState(normalizeCode(initialCode));
  const [found, setFound] = useState<TableView | null>(null);
  const [name, setName] = useState(savedPlayerName);
  const [nation, setNation] = useState(() => defaultNation(game));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const codeId = useId();
  const taken = found ? found.standings.map((s) => s.nation) : [];
  const nations = found ? freeNations(found.block, found.playerCount, taken) : [];
  // A nation someone at the table already has (or one not in this game) isn't offered, so it isn't picked.
  const picked = nations.some((n) => n.civ === nation) ? nation : '';
  // In a game with two sets of Advances, the nation picked says which this phone tracks.
  const joining = found && (picked || !game || playerCountRange(found.block, found.playerCount) !== playerCountRange(found.block, game.playerCount) ? seatGame(found.block, found.playerCount, picked) : sameTable(found.block, game.block) ? game.block : found.block);
  const differentBlock = !!game && !!joining && !sameGame(joining, game.block);

  const find = async () => {
    setBusy(true);
    setError(null);
    try {
      const v = await findGame(code);
      if (v.status === 'ended') setError(`Game ${v.code} has ended.`);
      else setFound(v);
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  };

  const submit = async () => {
    if (!found || !joining) return;
    if (differentBlock && !window.confirm(`Game ${found.code} is ${BLOCKS[found.block].name}. Joining it as ${picked} starts a new game on this phone and clears your Advances and credits.`))
      return;
    setBusy(true);
    setError(null);
    const fresh = !game || differentBlock;
    try {
      const from = fresh ? newGame(joining, found.playerCount) : game;
      const v = await join(found, name.trim(), picked, snapshotOf(from), progressOf(from));
      if (fresh) dispatch({ type: 'start', block: joining, playerCount: v.playerCount });
      dispatch({ type: 'setView', view: { ast: v.astMode } });
      onJoined?.();
      onClose();
    } catch (e) {
      setError(errorText(e));
      setBusy(false);
    }
  };

  return (
    <Sheet
      title={found ? `Join game ${found.code}` : 'Join a shared game'}
      subtitle={found ? `${BLOCKS[found.block].name} · ${tableCountLabel(found.block, found.playerCount)} players · ${astLabel(found.astMode)}` : undefined}
      onClose={onClose}
      footer={
        found ? (
          <button type="button" className="btn btn-primary" disabled={busy || !name.trim() || !picked} onClick={submit}>
            Join
          </button>
        ) : (
          <button type="button" className="btn btn-primary" disabled={busy || code.length !== CODE_LENGTH} onClick={find}>
            Find game
          </button>
        )
      }
    >
      <form
        onSubmit={(e) => {
          e.preventDefault();
          void (found ? picked && name.trim() && submit() : code.length === CODE_LENGTH && find());
        }}
      >
        {!found ? (
          <div className="field stack">
            <label htmlFor={codeId}>Game code</label>
            <input
              id={codeId}
              className="code-input"
              value={code}
              autoCapitalize="characters"
              autoComplete="off"
              spellCheck={false}
              inputMode="text"
              placeholder="K7QX"
              onChange={(e) => setCode(normalizeCode(e.target.value))}
            />
            <span className="hint">Ask the host for the {CODE_LENGTH}-character code on their Game tab.</span>
          </div>
        ) : (
          <>
            <PlayerFields name={name} nation={picked} setName={setName} setNation={setNation} nations={nations} taken={taken} />
            {differentBlock && <p className="hint">{sameTable(found.block, game!.block) ? `This phone is tracking a nation with the other set of Advances: joining as ${picked} starts a new game.` : `This phone is tracking ${BLOCKS[game!.block].name}: joining starts a new game for ${BLOCKS[found.block].name}.`}</p>}
          </>
        )}
        {error && (
          <p className="shared-error" role="alert">
            {error}
          </p>
        )}
        <button type="submit" hidden />
      </form>
    </Sheet>
  );
}
