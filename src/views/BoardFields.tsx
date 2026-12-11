import { rulesFor } from '../data';
import { TOKEN_POOL } from '../engine/game';
import { mapFromStock, potentialCities, tokenCount } from '../engine/selectors';
import { AST_MAX, AST_START, LATE_IRON_AGE_POSITION, MAX_CITIES } from '../engine/standings';
import { Sheet } from '../components/Sheet';
import { Segmented, Stepper } from '../components/ui';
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
  const cells = [
    { label: 'Cities', value: game.board.cities, problem: false },
    { label: 'Population', value: count.map, problem: unsupported },
    { label: 'Treasury', value: count.treasury, problem: false },
    { label: 'Stock', value: count.stock, problem: count.over > 0 },
  ];
  const problems = [
    unsupported && 'not enough population to support your cities',
    count.over > 0 && `map and treasury are ${count.over} over ${TOKEN_POOL} tokens`,
  ].filter(Boolean);
  return (
    <button
      type="button"
      className="board-strip"
      aria-label={`Board: ${cells.map((c) => `${c.label} ${c.value}`).join(', ')}${problems.length ? `. Check: ${problems.join('; ')}` : ''}. Change`}
      onClick={onOpen}
    >
      {cells.map((c) => (
        <span key={c.label} className={`board-cell${c.problem ? ' bad' : ''}`}>
          <span className="board-label">{c.label}</span>
          <span className="board-value">
            {c.value}
            {c.problem && <span className="board-flag">!</span>}
          </span>
        </span>
      ))}
    </button>
  );
}

export function BoardSheet({ onClose }: { onClose: () => void }) {
  const { game } = useGame();
  const unsupported = potentialCities(game).lacking;
  return (
    <Sheet title="Your board" onClose={onClose}>
      <div className="section">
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
