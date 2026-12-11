import { useState } from 'react';
import { rulesFor } from '../data';
import { MAX_TURN, staleValues, TOKEN_POOL } from '../engine/game';
import { mapFromStock, potentialCities, tokenCount } from '../engine/selectors';
import { BASE_TAX_RATE, taxDue, taxRates } from '../engine/sequence';
import type { SharedAstMode } from '../engine/standings';
import { AST_MAX, AST_START, checkpointScore, LATE_IRON_AGE_POSITION, MAX_CITIES, nextAgeChecks } from '../engine/standings';
import { Sheet } from '../components/Sheet';
import { Segmented, Stepper } from '../components/ui';
import { useShared } from '../state/shared';
import { useGame } from '../state/store';

/*
 * Cities, population, treasury and A.S.T. position: the counts the sequence of play keeps asking
 * for. They are edited from the board strip in the header and from the tabs that use them, and
 * every one of those edits the same values.
 */

export function CitiesField() {
  const { game, dispatch } = useGame();
  return (
    <div className="field">
      <label>Cities on the map</label>
      <Stepper label="cities" value={game.board.cities} min={0} max={MAX_CITIES} onChange={(cities) => dispatch({ type: 'setBoard', board: { cities } })} />
    </div>
  );
}

/** Population tokens, entered either as the count on the map or as what's left in stock. */
export function PopulationField() {
  const { game, dispatch } = useGame();
  const stockMode = game.board.tokensAsReserve;
  const count = tokenCount(game);
  return (
    <div className="field stack">
      <label>
        Population tokens
        <span className="hint num">
          {stockMode ? `${count.map} on the map` : `${count.stock} in stock`}
          {count.treasury > 0 && `, ${count.treasury} in treasury`} of {TOKEN_POOL}
        </span>
      </label>
      <div className="token-entry">
        <Segmented
          label="Count tokens"
          value={stockMode ? 'stock' : 'map'}
          options={[
            { value: 'map', label: 'On map' },
            { value: 'stock', label: 'In stock' },
          ]}
          onChange={(m) => dispatch({ type: 'setBoard', board: { tokensAsReserve: m === 'stock' } })}
        />
        <Stepper
          editable
          label={stockMode ? 'tokens in stock' : 'tokens on the map'}
          value={stockMode ? count.stock : count.map}
          min={0}
          max={stockMode ? Math.max(0, TOKEN_POOL - count.treasury) : TOKEN_POOL}
          onChange={(n) => dispatch({ type: 'setBoard', board: { tokens: stockMode ? mapFromStock(game, n) : n } })}
        />
      </div>
      {count.over > 0 && <p className="bad field-problem">Map and treasury add up to {count.over} more than your {TOKEN_POOL} tokens. Check both counts.</p>}
    </div>
  );
}

export function TreasuryField() {
  const { game, dispatch } = useGame();
  const doubler = rulesFor(game.block).treasuryDoubler;
  const doubled = game.owned.includes(doubler);
  return (
    <div className="field">
      <label>
        Treasury
        <span className="hint">{doubled ? `Counts double for Advances (${doubler})` : 'Tokens in your treasury'}</span>
      </label>
      <Stepper
        editable
        label="treasury tokens"
        value={game.funding.treasury}
        min={0}
        max={TOKEN_POOL}
        onChange={(treasury) => dispatch({ type: 'setTreasury', treasury })}
      />
    </div>
  );
}

export function AstPositionField() {
  const { game, dispatch } = useGame();
  return (
    <div className="field">
      <label htmlFor="ast-position">
        A.S.T. position
        <span className="hint">Your succession marker’s space: 1 at the start, {LATE_IRON_AGE_POSITION} for the Late Iron Age.</span>
      </label>
      <Stepper
        label="A.S.T. position"
        editable
        value={game.board.astPosition}
        min={AST_START}
        max={AST_MAX}
        onChange={(astPosition) => dispatch({ type: 'setBoard', board: { astPosition } })}
      />
    </div>
  );
}

/** The board counts in the header, on every tab. Tap to change them. */
export function BoardStrip({ onOpen }: { onOpen: () => void }) {
  const { game } = useGame();
  const count = tokenCount(game);
  const unsupported = potentialCities(game).lacking;
  const stale = staleValues(game);
  // A value last set on an earlier turn is a reminder to check it, never a problem.
  const cells = [
    { label: 'Cities', value: game.board.cities, problem: false, setOn: stale.cities ? game.setOn.cities : null },
    { label: 'Population', value: count.map, problem: unsupported, setOn: stale.tokens ? game.setOn.tokens : null },
    { label: 'Treasury', value: count.treasury, problem: false, setOn: stale.treasury ? game.setOn.treasury : null },
    { label: 'Stock', value: count.stock, problem: count.over > 0, setOn: null },
  ];
  const problems = [
    unsupported && 'not enough population to support your cities',
    count.over > 0 && `map and treasury are ${count.over} over ${TOKEN_POOL} tokens`,
  ].filter(Boolean);
  return (
    <button
      type="button"
      className="board-strip"
      aria-label={`Board, turn ${game.turn}: ${cells.map((c) => `${c.label} ${c.value}${c.setOn ? ` (last set turn ${c.setOn})` : ''}`).join(', ')}${problems.length ? `. Check: ${problems.join('; ')}` : ''}. Change`}
      onClick={onOpen}
    >
      {cells.map((c) => (
        <span key={c.label} className={`board-cell${c.problem ? ' bad' : ''}${c.setOn ? ' stale' : ''}`}>
          <span className="board-label">{c.label}</span>
          <span className="board-value">
            {c.value}
            {c.problem && <span className="board-flag">!</span>}
            {c.setOn && (
              <span className="board-stale" title={`Last set turn ${c.setOn}`}>
                T{c.setOn}
              </span>
            )}
          </span>
        </span>
      ))}
    </button>
  );
}

/** The turn this phone is on, to correct a slip: ending a turn is what normally moves it. */
export function TurnField() {
  const { game, dispatch } = useGame();
  return (
    <div className="field">
      <label>
        Turn
        <span className="hint">Moves on when you end your turn. Change it to fix a mistake.</span>
      </label>
      <Stepper label="turn" editable value={game.turn} min={1} max={MAX_TURN} onChange={(turn) => dispatch({ type: 'setTurn', turn })} />
    </div>
  );
}

/**
 * Tax Collection for this turn: tax from stock into treasury, with the rate your Advances allow
 * and any shortfall. Offered once a turn; it can be undone, or skipped.
 */
function TaxRow() {
  const { game, dispatch } = useGame();
  const rates = taxRates(game);
  const [rate, setRate] = useState(BASE_TAX_RATE);
  const done = game.taxed?.turn === game.turn ? game.taxed : null;
  if (done) {
    return (
      <div className="field turn-row is-done">
        <label>
          Tax collected
          <span className="hint num">{done.amount} from stock into treasury</span>
        </label>
        <button type="button" className="btn btn-quiet" onClick={() => dispatch({ type: 'undoTax' })}>
          Undo
        </button>
      </div>
    );
  }
  const tax = taxDue(game, rates.includes(rate) ? rate : BASE_TAX_RATE);
  const cities = `${tax.taxedCities} ${tax.taxedCities === 1 ? 'city' : 'cities'}`;
  return (
    <div className="field stack turn-row">
      <div className="turn-row-main">
        <label>
          Collect tax
          <span className="hint num">
            {cities} × {tax.rate} = {tax.due} from stock{tax.exemptBy && ` (2 exempt: ${tax.exemptBy})`}
          </span>
        </label>
        <button type="button" className="btn" onClick={() => dispatch({ type: 'collectTax', amount: tax.collected })}>
          Collect {tax.collected}
        </button>
      </div>
      {rates.length > 1 && (
        <Segmented
          label="Tax rate"
          value={tax.rate}
          onChange={setRate}
          options={rates.map((r) => ({ value: r, label: `Rate ${r}` }))}
        />
      )}
      {tax.short > 0 && (
        <p className={`field-problem${tax.protectedBy ? '' : ' bad'}`}>
          Stock has {tax.collected}: {tax.short} short.{' '}
          {tax.protectedBy ? `No tax revolt (${tax.protectedBy}).` : 'Tax revolt: resolve it at the table.'}
        </p>
      )}
    </div>
  );
}

/** The census in Population Expansion: population on the map, which sets the order of movement. */
function CensusRow() {
  const { game, dispatch } = useGame();
  const done = game.census?.turn === game.turn ? game.census : null;
  const [editing, setEditing] = useState(false);
  // Follows population on the map until you change it here.
  const [draft, setCount] = useState<number | null>(null);
  const count = draft ?? game.board.tokens;
  if (done && !editing) {
    return (
      <div className="field turn-row is-done">
        <label>
          Census taken
          <span className="hint num">{done.count} on the map</span>
        </label>
        <button
          type="button"
          className="btn btn-quiet"
          onClick={() => {
            setCount(done.count);
            setEditing(true);
          }}
        >
          Change
        </button>
      </div>
    );
  }
  return (
    <div className="field stack turn-row">
      <label>
        Take census
        <span className="hint">Population on the map after expansion. It sets the order of movement.</span>
      </label>
      <div className="turn-row-main">
        <Stepper editable label="census" value={count} min={0} max={TOKEN_POOL} onChange={setCount} />
        <button
          type="button"
          className="btn"
          onClick={() => {
            dispatch({ type: 'takeCensus', count });
            setCount(null);
            setEditing(false);
          }}
        >
          Count {count}
        </button>
      </div>
    </div>
  );
}

/** What the start of this turn asks for: tax, then the census. Both optional. */
export function ThisTurn() {
  return (
    <>
      <TaxRow />
      <CensusRow />
    </>
  );
}

export function EndTurnButton({ onClick, primary = false }: { onClick: () => void; primary?: boolean }) {
  const { game } = useGame();
  return (
    <button type="button" className={`btn btn-block${primary ? ' btn-primary' : ''}`} onClick={onClick}>
      End turn {game.turn}
    </button>
  );
}

export function BoardSheet({ onClose, onEndTurn }: { onClose: () => void; onEndTurn: () => void }) {
  const { game } = useGame();
  const unsupported = potentialCities(game).lacking;
  return (
    <Sheet title="Your board" subtitle={`Turn ${game.turn}`} onClose={onClose} footer={<EndTurnButton primary onClick={onEndTurn} />}>
      <div className="section">
        <h3>This turn</h3>
        <ThisTurn />
      </div>
      <div className="section">
        <TurnField />
        <CitiesField />
        <PopulationField />
        {unsupported && <p className="bad field-problem">You don't have enough population to support your cities.</p>}
        <TreasuryField />
        <AstPositionField />
      </div>
      <p className="muted" style={{ fontSize: 13 }}>
        Change these whenever they change on the table. Taxes move tokens from stock to treasury, and paying from treasury puts them back.
      </p>
    </Sheet>
  );
}

/**
 * How the end of turn is scored and which A.S.T. guide checks the next age: the shared game's,
 * when this phone has a seat in the game it is showing, else this phone's own guide (Basic if off).
 */
function useTurnScoring(): { mode: SharedAstMode; others: number[] } {
  const { game } = useGame();
  const { seat, view } = useShared();
  const shared = seat && view?.code === seat.code && view.status === 'active' ? view : null;
  const mode: SharedAstMode = shared?.astMode ?? (game.view.ast === 'expert' ? 'expert' : 'basic');
  const others = shared ? shared.standings.filter((r) => r.seat !== seat!.seat).map((r) => r.score.astPosition) : [];
  return { mode, others };
}

/**
 * The end-of-turn checkpoint: check cities, population and treasury, then choose where the
 * succession marker goes. Nothing here is required; the requirements are shown, not enforced.
 */
export function EndTurnSheet({ onClose }: { onClose: () => void }) {
  const { game, dispatch } = useGame();
  const { mode, others } = useTurnScoring();
  const [astPosition, setAstPosition] = useState(() => Math.min(AST_MAX, game.board.astPosition + 1));
  const next = nextAgeChecks(game, mode);
  const unsupported = potentialCities(game).lacking;
  const score = checkpointScore(game, mode, astPosition, others);
  const confirm = () => {
    dispatch({ type: 'endTurn', astPosition, score, at: new Date().toISOString() });
    onClose();
  };
  return (
    <Sheet
      title={`End turn ${game.turn}`}
      subtitle="Check your board, then move your succession marker"
      onClose={onClose}
      footer={
        <>
          <button type="button" className="btn" onClick={onClose}>
            Cancel
          </button>
          <button type="button" className="btn btn-primary" onClick={confirm}>
            End turn {game.turn}
          </button>
        </>
      }
    >
      <div className="section">
        <CitiesField />
        <PopulationField />
        {unsupported && <p className="bad field-problem">You don't have enough population to support your cities.</p>}
        <TreasuryField />
      </div>
      <div className="section">
        <h3>A.S.T. alteration</h3>
        <div className="field">
          <label>
            A.S.T. position
            <span className="hint">Now {game.board.astPosition}. Where does your marker go?</span>
          </label>
          <Stepper label="A.S.T. position after this turn" editable value={astPosition} min={AST_START} max={AST_MAX} onChange={setAstPosition} />
        </div>
        {next ? (
          <p className="age-check">
            <strong>{next.age.name}:</strong>{' '}
            {next.checks.map((c, i) => (
              <span key={c.label}>
                {i > 0 && ', '}
                {c.label} <span className={c.ok ? 'good' : 'bad'}>{c.ok ? '✓' : '✗'}</span>
                {!c.ok && <span className="muted"> (you have {c.have})</span>}
              </span>
            ))}
          </p>
        ) : (
          <p className="age-check muted">Every age’s requirements are met.</p>
        )}
        <p className="muted" style={{ fontSize: 13 }}>
          {mode === 'expert' ? 'Expert' : 'Basic'} A.S.T. Score after this turn: <span className="num">{score}</span>
        </p>
      </div>
    </Sheet>
  );
}
