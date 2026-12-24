import { useState } from 'react';
import { BLOCKS, nationByName } from '../data';
import { tableCountLabel } from '../engine/game';
import { Icon } from '../components/Icon';
import { Sheet } from '../components/Sheet';
import { NationList, NationSwatch } from '../components/ui';
import type { LobbyPlayer } from '../shared/lobby';
import { hostChoosesFirst, lobbyPlayers, nationChoices } from '../shared/lobby';
import type { TableView } from '../shared/megagames';
import type { Seat } from '../state/shared';
import { carriesOn, errorText, useShared, useStandingsPolling } from '../state/shared';
import { useStore } from '../state/store';
import { astLabel, Notice, RecordLine, ShareCode } from './SharedGameView';

/**
 * A shared game this phone has joined but not started playing: who is in it, the nations chosen,
 * and your own to choose. The host starts the game; anyone without a nation, or who joins late,
 * goes in once they choose one.
 */
export function LobbyScreen() {
  const { seat, view } = useShared();
  useStandingsPolling(true);
  if (!seat) return null;
  return (
    <main className="setup lobby">
      <Notice />
      {view ? <Lobby seat={seat} view={view} /> : <Loading code={seat.code} />}
    </main>
  );
}

function Loading({ code }: { code: string }) {
  const { forget } = useShared();
  return (
    <div className="empty">
      <p>Loading game {code}…</p>
      <button type="button" className="btn btn-quiet" onClick={forget}>
        Go back
      </button>
    </div>
  );
}

const list = (names: string[]) => (names.length < 2 ? (names[0] ?? '') : `${names.slice(0, -1).join(', ')} and ${names.at(-1)}`);

function Lobby({ seat, view }: { seat: Seat; view: TableView }) {
  const { game } = useStore();
  const { choose, startTable, cancel, leave, remove } = useShared();
  const [choosing, setChoosing] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const players = lobbyPlayers(view);
  const mine = players.find((p) => p.seat === seat.seat);
  const host = players.find((p) => p.host);
  const undecided = players.filter((p) => !p.nation && p.seat !== seat.seat).map((p) => p.name);
  const hostFirst = hostChoosesFirst(view, seat);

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

  const pick = (nation: string) => {
    setChoosing(false);
    if (nation === mine?.nation) return;
    if (
      game &&
      !carriesOn(game, seat.host ? seat : view, nation) &&
      !window.confirm(`This phone is tracking ${BLOCKS[game.block].name}. Playing ${nation} here starts a new game and clears your Advances and credits. Continue?`)
    )
      return;
    void act(() => choose(nation));
  };

  const start = () => {
    if (undecided.length && !window.confirm(`${list(undecided)} ${undecided.length === 1 ? 'hasn’t' : 'haven’t'} chosen a nation. Start anyway? They can still choose one and join in.`)) return;
    void act(startTable);
  };

  return (
    <>
      <div className="page-head">
        <h1>{view.name ?? 'Shared game'}</h1>
        <ShareCode code={view.code} />
      </div>
      <p className="shared-meta muted">
        {BLOCKS[view.block].name} · {tableCountLabel(view.block, view.playerCount)} players
        {(seat.host || host?.nation) && ` · ${astLabel(seat.host ? seat.astMode : view.astMode)}`}
      </p>
      <RecordLine view={view} />

      <section className="panel lobby-mine" aria-label="Your nation">
        {mine?.nation ? (
          <span className="grow lobby-nation">
            <NationSwatch nation={mine.nation} />
            <span>
              You’re playing <strong>{mine.nation}</strong>
            </span>
          </span>
        ) : (
          <span className="grow">{hostFirst ? `${hostFirst} chooses first: their nation says which Far East game this is.` : view.lobby ? 'Which nation are you playing?' : 'The game has started. Choose a nation to join in.'}</span>
        )}
        {(view.lobby || !mine?.nation) && (
          <button type="button" className={`btn${mine?.nation ? '' : ' btn-primary'}`} disabled={busy || !!hostFirst} onClick={() => setChoosing(true)}>
            {mine?.nation ? 'Change' : 'Choose nation'}
          </button>
        )}
      </section>

      <h2>
        Players <span className="num">{players.length}</span>
      </h2>
      <ul className="lobby-players" aria-live="polite">
        {players.map((p) => (
          <PlayerRow
            key={p.seat}
            player={p}
            mine={p.seat === seat.seat}
            onRemove={
              seat.host && !p.host
                ? () => {
                    if (window.confirm(`Remove ${p.name} from the game?`)) void act(() => remove(p.seat));
                  }
                : undefined
            }
          />
        ))}
      </ul>
      {view.lobby && <p className="setup-note">{seat.host ? 'Others join with the code above. Tap it to share a link.' : `Waiting for ${host?.name ?? 'the host'} to start the game.`}</p>}

      {error && (
        <p className="shared-error" role="alert">
          {error}
        </p>
      )}
      {seat.host && view.lobby && (
        <div className="setup-cta">
          <button type="button" className="btn btn-primary btn-block" disabled={busy || !mine?.nation} onClick={start}>
            Start the game
          </button>
          {!mine?.nation && <p className="setup-note">Choose your own nation first.</p>}
        </div>
      )}
      <div className="shared-actions">
        {seat.host && view.lobby ? (
          <button
            type="button"
            className="btn btn-quiet btn-danger btn-block"
            disabled={busy}
            onClick={() => {
              if (window.confirm('Cancel this game for everyone who has joined?')) void act(cancel);
            }}
          >
            Cancel the game
          </button>
        ) : (
          !seat.host && (
            <button
              type="button"
              className="btn btn-quiet btn-danger btn-block"
              disabled={busy}
              onClick={() => {
                if (window.confirm(`Leave game ${view.code}?`)) void act(leave);
              }}
            >
              Leave the game
            </button>
          )
        )}
      </div>

      {choosing && (
        <Sheet title="Choose nation" subtitle="In A.S.T. order" onClose={() => setChoosing(false)}>
          <NationList nations={nationChoices(view, seat, !seat.modules && !!game)} selected={mine?.nation ? nationByName(mine.nation)?.id : undefined} onPick={(n) => pick(n.civ)} label="Nations still free" />
          {view.standings.some((r) => r.seat !== seat.seat) && (
            <p className="hint lobby-taken">
              Taken:{' '}
              {view.standings
                .filter((r) => r.seat !== seat.seat)
                .map((r) => `${r.nation} (${r.name})`)
                .join(', ')}
            </p>
          )}
        </Sheet>
      )}
    </>
  );
}

function PlayerRow({ player, mine, onRemove }: { player: LobbyPlayer; mine: boolean; onRemove?: () => void }) {
  return (
    <li className={mine ? 'is-mine' : undefined}>
      <span className="grow lobby-name">
        {player.name}
        <span className="muted">
          {mine && ' (you)'}
          {player.host && ' · host'}
        </span>
      </span>
      {player.nation ? (
        <span className="lobby-nation">
          <NationSwatch nation={player.nation} />
          {player.nation}
        </span>
      ) : (
        <span className="muted">Choosing…</span>
      )}
      {onRemove && (
        <button type="button" className="icon-btn" aria-label={`Remove ${player.name}`} onClick={onRemove}>
          <Icon name="close" />
        </button>
      )}
    </li>
  );
}
