import { useState } from 'react';
import { buildingById, rulesFor } from '../data';
import { BOAT_TOKENS, BOATS_PER_TURN, MAX_BOATS, staleValues, TOKEN_POOL } from '../engine/game';
import { CITY_LIMIT, cityCost, citySupport, mapFromStock, potentialCities, tokenCount } from '../engine/selectors';
import { BASE_TAX_RATE, expansionDefault, taxDue, taxRates } from '../engine/sequence';
import type { SharedAstMode } from '../engine/standings';
import { astMove, checkpointScore, MAX_CITIES } from '../engine/standings';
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

/**
 * Tax Collection for this turn: tax from stock into treasury, with the rate your Advances allow
 * and any shortfall. Offered once a turn; it can be undone, or skipped.
 */
function TaxRow() {
  const { game, dispatch } = useGame();
  const rates = taxRates(game);
  const [rate, setRate] = useState(BASE_TAX_RATE);
  const done = game.taxed?.turn === game.turn ? game.taxed : null;
  // No cities, no tax.
  if (!done && game.board.cities === 0) return null;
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

/**
 * Population Expansion: tokens from stock onto the map, doubling them as far as stock allows
 * unless you change the number. The population on the map afterwards is the census, which sets
 * the order of movement. Offered once a turn; it can be undone.
 */
function ExpandRow() {
  const { game, dispatch } = useGame();
  const done = game.expanded?.turn === game.turn ? game.expanded : null;
  const suggested = expansionDefault(game);
  const [draft, setDraft] = useState<number | null>(null);
  const added = draft ?? suggested;
  if (done) {
    return (
      <div className="field turn-row is-done">
        <label>
          {done.added > 0 ? 'Population expanded' : 'Population confirmed'}
          <span className="hint num">
            {done.added > 0 && `${done.added} from stock · `}
            {game.census?.turn === game.turn ? game.census.count : game.board.tokens} on the map
          </span>
        </label>
        <button type="button" className="btn btn-quiet" onClick={() => dispatch({ type: 'undoExpand' })}>
          Undo
        </button>
      </div>
    );
  }
  const onMap = game.board.tokens;
  return (
    <div className="field stack turn-row">
      <label>
        Expand population
        <span className="hint num">
          {suggested === onMap ? `Doubles your ${onMap} on the map` : `Stock has ${suggested} left to add to your ${onMap}`}. The total is your census, which sets the order of movement.
        </span>
      </label>
      <div className="turn-row-main">
        <Stepper editable label="tokens to add" value={added} min={0} max={tokenCount(game).stock} onChange={setDraft} />
        <button
          type="button"
          className="btn"
          onClick={() => {
            dispatch({ type: 'expand', added });
            setDraft(null);
          }}
        >
          {added > 0 ? `Add ${added}` : `Keep ${onMap}`}
        </button>
      </div>
    </div>
  );
}

/**
 * City Construction: cities on city sites (6 tokens) and in the wilderness (12), with the tokens
 * Advances let come from treasury. Offered once a turn; it can be undone, or skipped.
 */
function BuildRow({ focus = false }: { focus?: boolean }) {
  const { game, dispatch } = useGame();
  const done = game.built?.turn === game.turn ? game.built : null;
  const [sites, setSites] = useState(0);
  const [wilderness, setWilderness] = useState(0);
  const [fromTreasury, setFromTreasury] = useState<number | null>(null);
  const scrollTo = (el: HTMLDivElement | null) => {
    if (focus && el) el.scrollIntoView({ block: 'center' });
  };
  if (done) {
    const n = done.sites + done.wilderness;
    return (
      <div className="field turn-row is-done" ref={scrollTo}>
        <label>
          {n === 1 ? 'City built' : `${n} cities built`}
          <span className="hint num">
            {done.tokens} from the map{done.treasury > 0 && `, ${done.treasury} from treasury`} back to stock
          </span>
        </label>
        <button type="button" className="btn btn-quiet" onClick={() => dispatch({ type: 'undoBuild' })}>
          Undo
        </button>
      </div>
    );
  }
  const count = sites + wilderness;
  const cost = cityCost(game, sites, wilderness);
  const maxTreasury = Math.min(cost.maxFromTreasury, game.funding.treasury);
  const treasury = Math.min(fromTreasury ?? 0, maxTreasury);
  const fromMap = cost.total - treasury;
  const room = CITY_LIMIT - game.board.cities;
  const short = fromMap - game.board.tokens;
  const est = potentialCities(game);
  const problem =
    count > room
      ? `You have ${game.board.cities} of ${CITY_LIMIT} cities: room for ${room} more.`
      : short > 0
        ? `That takes ${fromMap} tokens from the map, ${short} more than you have there.`
        : null;
  return (
    <div className="field stack turn-row" ref={scrollTo}>
      <label>
        Build cities
        <span className="hint num">
          {cost.perSite} tokens on a city site, {cost.perWilderness} in the wilderness
          {!est.lacking && ` · ${est.build} at most on sites`}
        </span>
      </label>
      <div className="turn-row-main">
        <span className="turn-row-label">On city sites</span>
        <Stepper label="cities on city sites" value={sites} min={0} max={Math.max(0, room - wilderness)} onChange={setSites} />
      </div>
      <div className="turn-row-main">
        <span className="turn-row-label">In the wilderness</span>
        <Stepper label="cities in the wilderness" value={wilderness} min={0} max={Math.max(0, room - sites)} onChange={setWilderness} />
      </div>
      {cost.treasuryBy.length > 0 && count > 0 && (
        <div className="turn-row-main">
          <span className="turn-row-label">
            From treasury
            <span className="hint">{cost.treasuryBy.join(', ')}</span>
          </span>
          <Stepper label="tokens from treasury" value={treasury} min={0} max={maxTreasury} onChange={setFromTreasury} />
        </div>
      )}
      {problem && <p className="bad field-problem">{problem}</p>}
      <button
        type="button"
        className="btn"
        disabled={count === 0 || !!problem}
        onClick={() => {
          dispatch({ type: 'buildCities', sites, wilderness, fromTreasury: treasury });
          setSites(0);
          setWilderness(0);
          setFromTreasury(null);
        }}
      >
        {count === 0 ? 'Build' : `Build ${count} · ${fromMap} from the map${treasury ? `, ${treasury} from treasury` : ''}`}
      </button>
    </div>
  );
}

/**
 * Boats: the count, the upkeep for boats from earlier turns (1 population or 1 treasury each, or
 * they're destroyed), and building new ones (2 tokens from population or treasury, up to 4 a turn).
 */
function BoatsRow() {
  const { game, dispatch } = useGame();
  const built = game.boatBuild?.turn === game.turn ? game.boatBuild : null;
  const upkept = game.boatUpkeep?.turn === game.turn ? game.boatUpkeep : null;
  const carried = game.board.boats - (built?.count ?? 0);
  const [keepDraft, setKeep] = useState<number | null>(null);
  const [upkeepTreasury, setUpkeepTreasury] = useState(0);
  const [count, setCount] = useState(1);
  const [buildTreasury, setBuildTreasury] = useState(0);
  const { treasury } = game.funding;
  const onMap = game.board.tokens;

  const keep = Math.min(keepDraft ?? carried, carried);
  const keepTreasury = Math.min(upkeepTreasury, keep, treasury);
  const keepMap = keep - keepTreasury;

  const room = Math.max(0, Math.min(BOATS_PER_TURN, MAX_BOATS - game.board.boats));
  const n = Math.min(count, room);
  const cost = n * BOAT_TOKENS;
  const payTreasury = Math.min(buildTreasury, cost, treasury);
  const payMap = cost - payTreasury;

  const mapNote = (map: number, fromTreasury: number) =>
    [map > 0 && `${map} population`, fromTreasury > 0 && `${fromTreasury} treasury`].filter(Boolean).join(', ');

  return (
    <>
      <div className="field stack turn-row">
        <label>
          Boats
          <span className="hint">You can have up to {MAX_BOATS}. Change the count if one is lost on the table.</span>
        </label>
        <Segmented
          label="Boats"
          value={game.board.boats}
          options={Array.from({ length: MAX_BOATS + 1 }, (_, i) => ({ value: i, label: String(i) }))}
          onChange={(boats) => dispatch({ type: 'setBoard', board: { boats } })}
        />
      </div>

      {upkept ? (
        <div className="field turn-row is-done">
          <label>
            {upkept.kept === 1 ? '1 boat kept' : `${upkept.kept} boats kept`}
            {upkept.destroyed > 0 && `, ${upkept.destroyed} destroyed`}
            <span className="hint num">{mapNote(upkept.map, upkept.treasury) || 'No upkeep paid'}</span>
          </label>
          <button type="button" className="btn btn-quiet" onClick={() => dispatch({ type: 'undoBoatUpkeep' })}>
            Undo
          </button>
        </div>
      ) : (
        carried > 0 && (
          <div className="field stack turn-row">
            <label>
              Boat upkeep
              <span className="hint">1 population or 1 treasury for each boat from earlier turns, or it’s destroyed</span>
            </label>
            <div className="turn-row-main">
              <span className="turn-row-label">Boats to keep</span>
              <Stepper label="boats to keep" value={keep} min={0} max={carried} onChange={setKeep} />
            </div>
            {keep > 0 && treasury > 0 && (
              <div className="turn-row-main">
                <span className="turn-row-label">
                  Paid from treasury
                  <span className="hint">The rest from population</span>
                </span>
                <Stepper label="upkeep from treasury" value={keepTreasury} min={0} max={Math.min(keep, treasury)} onChange={setUpkeepTreasury} />
              </div>
            )}
            {keepMap > onMap && <p className="bad field-problem">That takes {keepMap} population, and you have {onMap} on the map.</p>}
            <button
              type="button"
              className="btn"
              disabled={keepMap > onMap}
              onClick={() => {
                dispatch({ type: 'payBoatUpkeep', keep, fromTreasury: keepTreasury });
                setKeep(null);
                setUpkeepTreasury(0);
              }}
            >
              {keep === carried
                ? `Keep ${keep === 1 ? '1 boat' : `all ${keep}`} · ${mapNote(keepMap, keepTreasury)}`
                : keep === 0
                  ? `Destroy ${carried === 1 ? '1 boat' : `${carried} boats`}`
                  : `Keep ${keep}, destroy ${carried - keep} · ${mapNote(keepMap, keepTreasury)}`}
            </button>
          </div>
        )
      )}

      {built ? (
        <div className="field turn-row is-done">
          <label>
            {built.count === 1 ? 'Boat built' : `${built.count} boats built`}
            <span className="hint num">{mapNote(built.map, built.treasury)}</span>
          </label>
          <button type="button" className="btn btn-quiet" onClick={() => dispatch({ type: 'undoBoatBuild' })}>
            Undo
          </button>
        </div>
      ) : room > 0 ? (
        <div className="field stack turn-row">
          <label>
            Build boats
            <span className="hint">
              {BOAT_TOKENS} tokens each, from population or treasury. Up to {BOATS_PER_TURN} in a turn.
            </span>
          </label>
          <div className="turn-row-main">
            <span className="turn-row-label">Boats to build</span>
            <Stepper label="boats to build" value={n} min={1} max={room} onChange={setCount} />
          </div>
          {treasury > 0 && (
            <div className="turn-row-main">
              <span className="turn-row-label">
                Paid from treasury
                <span className="hint">The rest from population</span>
              </span>
              <Stepper label="boat cost from treasury" value={payTreasury} min={0} max={Math.min(cost, treasury)} onChange={setBuildTreasury} />
            </div>
          )}
          {payMap > onMap && <p className="bad field-problem">That takes {payMap} population, and you have {onMap} on the map.</p>}
          <button
            type="button"
            className="btn"
            disabled={payMap > onMap}
            onClick={() => {
              dispatch({ type: 'buildBoats', count: n, fromTreasury: payTreasury });
              setCount(1);
              setBuildTreasury(0);
            }}
          >
            Build {n === 1 ? '1 boat' : `${n} boats`} · {mapNote(payMap, payTreasury)}
          </button>
        </div>
      ) : null}
    </>
  );
}

/**
 * City support: whether the population on the map supports every city. If it doesn't, cities are
 * reduced one at a time, each leaving as many tokens from stock as its area can hold.
 */
function SupportRow() {
  const { game, dispatch } = useGame();
  const [tokens, setTokens] = useState(3);
  const done = game.reduced?.turn === game.turn ? game.reduced : null;
  const { needed, short } = citySupport(game);
  const { stock } = tokenCount(game);
  const placed = Math.min(tokens, stock);
  if (!done && game.board.cities === 0) return null;
  return (
    <>
      <div className={`field turn-row${short === 0 ? ' is-done' : ''}`}>
        <label>
          City support
          <span className={`hint num${short > 0 ? ' bad' : ''}`}>
            {short > 0
              ? `Your cities need ${needed} on the map and you have ${game.board.tokens}: reduce a city`
              : needed === 0
                ? 'Your cities need no support'
                : `Supported: your cities need ${needed} of your ${game.board.tokens} on the map`}
          </span>
        </label>
      </div>
      {short > 0 && game.board.cities > 0 && (
        <div className="field stack turn-row">
          <div className="turn-row-main">
            <span className="turn-row-label">
              Tokens left behind
              <span className="hint">As many as the city’s area holds</span>
            </span>
            <Stepper label="tokens left by the reduced city" value={placed} min={0} max={Math.min(8, stock)} onChange={setTokens} />
          </div>
          <button type="button" className="btn" onClick={() => dispatch({ type: 'reduceCity', tokens: placed })}>
            Reduce 1 city · {placed} from stock onto the map
          </button>
        </div>
      )}
      {done && (
        <div className="field turn-row is-done">
          <label>
            {done.cities === 1 ? '1 city reduced' : `${done.cities} cities reduced`}
            <span className="hint num">{done.tokens} from stock onto the map</span>
          </label>
          <button type="button" className="btn btn-quiet" onClick={() => dispatch({ type: 'undoReduce' })}>
            Undo
          </button>
        </div>
      )}
    </>
  );
}

/** What this turn asks for, in the order the turn goes: tax, expansion (the census), boats (built during movement), cities (built after it), support. All optional. */
export function ThisTurn({ focus }: { focus?: 'build' }) {
  return (
    <>
      <TaxRow />
      <ExpandRow />
      <BoatsRow />
      <BuildRow focus={focus === 'build'} />
      <SupportRow />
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

export function BoardSheet({ onClose, focus, onEndTurn }: { onClose: () => void; focus?: 'build'; onEndTurn?: () => void }) {
  const { game } = useGame();
  const unsupported = potentialCities(game).lacking;
  return (
    <Sheet title="Your board" subtitle={`Turn ${game.turn}`} onClose={onClose}>
      <div className="section">
        <h3>This turn</h3>
        <ThisTurn focus={focus} />
      </div>
      <div className="section">
        <h3>Adjust board</h3>
        <CitiesField />
        <PopulationField />
        {unsupported && <p className="bad field-problem">You don't have enough population to support your cities.</p>}
        <TreasuryField />
        <p className="muted" style={{ fontSize: 13 }}>
          Change these whenever they change on the table.
        </p>
      </div>
      {onEndTurn && (
        <div className="section">
          {game.ended?.turn === game.turn ? (
            <p className="muted">Turn {game.turn} ended. The Game tab shows who the table is waiting for.</p>
          ) : (
            <EndTurnButton primary onClick={onEndTurn} />
          )}
        </div>
      )}
    </Sheet>
  );
}

/** The nation this player plays: the one they joined a shared game as, or else the one they chose. */
export function usePlayerNation(): string | undefined {
  const { game } = useGame();
  const { seat, view } = useShared();
  const seated = seat && view?.code === seat.code ? view.standings.find((r) => r.seat === seat.seat)?.nation : undefined;
  return seated || (game.buildings.civ ? buildingById(game.buildings.civ)?.civ : undefined);
}

/** Whether this phone is in a shared game that is still going: then the table ends turns together. */
export function useTableTurns(): boolean {
  const { seat, view } = useShared();
  return !!seat && view?.code === seat.code && view.status === 'active';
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
 * The end-of-turn checkpoint: check cities, population and treasury, and see whether the
 * succession marker moves (the rules decide; it can't be changed here). In a shared game the
 * turn then waits for the rest of the table; alone, the next turn starts at once.
 */
export function EndTurnSheet({ onClose }: { onClose: () => void }) {
  const { game, dispatch } = useGame();
  const { mode, others } = useTurnScoring();
  const nation = usePlayerNation();
  const table = useTableTurns();
  const move = astMove(game, mode, nation);
  const unsupported = potentialCities(game).lacking;
  const score = checkpointScore(game, mode, move.to, others);
  const confirm = () => {
    const at = new Date().toISOString();
    if (table) dispatch({ type: 'markEnded', astPosition: move.to, score, at });
    else dispatch({ type: 'endTurn', astPosition: move.to, score, at, turn: game.turn });
    onClose();
  };
  return (
    <Sheet
      title={`End turn ${game.turn}`}
      subtitle="Check your board before the A.S.T. alteration"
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
        <p className={`ast-move${move.moves ? ' good' : move.to < move.from ? ' bad' : ''}`}>
          {move.moves ? `Move forward to space ${move.to}` : move.to < move.from ? `Go back to space ${move.to}` : `Stay on space ${move.from}`}
          {move.next && <span className="muted"> · {move.next.age.name}</span>}
        </p>
        {move.noCities && <p className="age-check">With no cities on the map past the Stone Age, the Expert A.S.T. moves your marker back one space.</p>}
        {move.next && !move.moves && (
          <p className="age-check">
            Space {move.next.space} needs{' '}
            {move.next.checks.map((c, i) => (
              <span key={c.label}>
                {i > 0 && ', '}
                {c.label} <span className={c.ok ? 'good' : 'bad'}>{c.ok ? '✓' : '✗'}</span>
                {!c.ok && <span className="muted"> (you have {c.have})</span>}
              </span>
            ))}
          </p>
        )}
        {!move.next && !move.noCities && <p className="age-check muted">Your marker is at the end of the A.S.T.</p>}
        <p className="muted" style={{ fontSize: 13 }}>
          {mode === 'expert' ? 'Expert' : 'Basic'} A.S.T. Score after this turn: <span className="num">{score}</span>
          {table && '. The next turn starts once everyone at the table has ended this one.'}
        </p>
      </div>
    </Sheet>
  );
}
