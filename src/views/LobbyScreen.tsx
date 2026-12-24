import { useState } from 'react';
import { BLOCKS, nationByName, sameTable } from '../data';
import { tableCountLabel } from '../engine/game';
import { Sheet } from '../components/Sheet';
import { NationList, NationSwatch } from '../components/ui';
import { hostChoosesFirst, lobbyPlayers, nationChoices } from '../shared/lobby';
import type { TableView } from '../shared/megagames';
import type { Seat } from '../state/shared';
import { carriesOn, errorText, useShared, useStandingsPolling } from '../state/shared';
import { useStore } from '../state/store';
import { astLabel, Notice, PlayerRow, RecordLine, ShareCode } from './SharedGameView';

/**
 * A shared game this phone has joined but the host hasn't started: who is in it, the nations chosen,
 * and your own to choose, now or in the game by the end of turn 1.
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

function Lobby({ seat, view }: { seat: Seat; view: TableView }) {
  const { game } = useStore();
  const { choose, startTable, cancel, leave, remove } = useShared();
  const [choosing, setChoosing] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const players = lobbyPlayers(view);
  const mine = players.find((p) => p.seat === seat.seat);
  const host = players.find((p) => p.host);
  const hostFirst = hostChoosesFirst(view, seat);
  // Only where the host's nation says which box is played.
  const hostMustChoose = view.boxUnknown && !mine?.nation;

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
      sameTable(game.block, seat.host ? seat.block : view.block) &&
      !carriesOn(game, seat.host ? seat : view, nation) &&
      !window.confirm(`This phone is tracking ${BLOCKS[game.block].name}. Playing ${nation} here starts a new game and clears your Advances and credits. Continue?`)
    )
      return;
    void act(() => choose(nation));
  };

  return (
    <>
      <div className="page-head">
        <h1>{view.name ?? 'Shared game'}</h1>
        <ShareCode code={view.code} />
      </div>
      <p className="shared-meta muted">
        {BLOCKS[view.block].name} · {tableCountLabel(view.block, view.playerCount)} players
        {(seat.host || view.astKnown) && ` · ${astLabel(seat.host ? seat.astMode : view.astMode)}`}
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
          <span className="grow">{hostFirst ? `${hostFirst} chooses first. Then you’ll see the nations in this game.` : view.lobby ? 'Choose your nation now, or in the game before you end turn 1.' : 'The game has started. Choose a nation to join in.'}</span>
        )}
        {(view.lobby || !mine?.nation) && (
          <button type="button" className={`btn${mine?.nation || (seat.host && view.lobby) ? '' : ' btn-primary'}`} disabled={busy || !!hostFirst} onClick={() => setChoosing(true)}>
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
          <button type="button" className="btn btn-primary btn-block" disabled={busy || hostMustChoose} onClick={() => void act(startTable)}>
            Start the game
          </button>
          <p className="setup-note">{hostMustChoose ? 'Choose your own nation first.' : 'Anyone without a nation can still choose one during turn 1.'}</p>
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
