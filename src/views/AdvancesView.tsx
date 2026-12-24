import { useState, type ReactNode } from 'react';
import type { Advance } from '../data';
import { BLOCKS, buildingById, COLOR_NAMES, COLORS, SPECIAL_BUILDING_VP } from '../data';
import type { FilterId, GameState, SortId } from '../engine/game';
import { isBarred } from '../engine/game';
import { chainDiscount, cost, costSummary, funds, onGoal, SPECIAL_BUILDING_NAME, visibleAdvances, worsenedCalamities } from '../engine/selectors';
import { Icon } from '../components/Icon';
import { advanceColors, GREY_FIELD } from '../components/ui';
import { reviewSpend, suggestSpend } from '../engine/spend';
import { useGame } from '../state/store';
import { usePlayerNation } from './BoardFields';
import { PaySheet, spendText } from './PaySheet';
import { BuildingSheet } from './Sheets';

const FILTERS: { id: FilterId; label: string }[] = [
  { id: 'unowned', label: 'Unowned' },
  { id: 'affordable', label: 'Affordable' },
  { id: 'almostAffordable', label: 'Within reach' },
  { id: 'goal', label: 'Goal' },
  { id: 'owned', label: 'Owned' },
  { id: 'all', label: 'All' },
];

export const SORTS: { id: SortId; label: string }[] = [
  { id: 'alpha', label: 'Name' },
  { id: 'cost', label: 'Cost' },
  { id: 'vp', label: 'VP' },
  { id: 'economy', label: 'VP per cost' },
  { id: 'discount', label: 'Discount' },
  { id: 'color', label: 'Color' },
  { id: 'chains', label: 'Chains' },
];

const FREE_PICK_TEXT = {
  cheapScience: { source: 'Anatomy', text: 'Take one Science advance priced under 100 for free.' },
  oneVP: { source: 'Primal Philosophy', text: 'Take one 1-VP advance for free.' },
};

type CardBonus = { kind: 'bonus-green' | 'bonus-black' | 'bonus-rainbow'; text: string; label: string };

/** Special purchase bonuses and free credits an Advance gives, shown beside its printed credits. */
function cardBonuses(a: Advance): CardBonus[] {
  if (a.name === 'Anatomy') return [{ kind: 'bonus-green', text: '<100', label: 'Free science card worth less than 100' }];
  if (a.name === 'Library') return [{ kind: 'bonus-black', text: '-40', label: '40 discount on purchases' }];
  const x = a.extraCredit;
  if (x === '10for40')
    return [
      { kind: 'bonus-rainbow', text: '40', label: '40 credits of your choice of colors' },
      { kind: 'bonus-rainbow', text: '-10', label: 'Give up 10 credits of one color' },
    ];
  if (typeof x === 'number' && x !== 0)
    return [{ kind: 'bonus-rainbow', text: `${Math.abs(x)}`, label: `${Math.abs(x)} credits of your choice of colors` }];
  return [];
}

export function AdvancesView({ onOpen, onNation, onFunds }: { onOpen: (name: string) => void; onNation: () => void; onFunds: () => void }) {
  const { game, dispatch } = useGame();
  const nation = usePlayerNation();
  const listing = visibleAdvances(game);
  const available = funds(game);
  const setView = (view: Partial<GameState['view']>) => dispatch({ type: 'setView', view });
  const [rules, setRules] = useState(false);

  return (
    <>
      {!nation && BLOCKS[game.block].sides && (
        <div className="notice" role="status">
          <span className="grow">
            These are {BLOCKS[game.block].rules === 'fe' ? 'The Far East’s' : 'The West and The East’s'} Civilization Advances. Your nation decides which you buy.
          </span>
          <button type="button" className="btn" onClick={onNation}>
            Choose nation
          </button>
        </div>
      )}
      {game.freePick ? (
        <div className="notice notice-accent" role="status">
          <Icon name="specials" />
          <div className="grow">
            <strong>{FREE_PICK_TEXT[game.freePick].source}:</strong> {FREE_PICK_TEXT[game.freePick].text}
          </div>
          <button type="button" className="btn btn-quiet" onClick={() => dispatch({ type: 'skipFreePick' })}>
            Skip
          </button>
        </div>
      ) : (
        <div className="toolbar">
          <label className="picker">
            <span className="picker-label">Show</span>
            <select aria-label="Show" value={game.view.filter} onChange={(e) => setView({ filter: e.target.value as FilterId })}>
              {FILTERS.map((f) => (
                <option key={f.id} value={f.id}>
                  {f.label}
                </option>
              ))}
            </select>
            <Icon name="chevronDown" />
          </label>
          <label className="picker">
            <span className="picker-label">Sort</span>
            <select aria-label="Sort" value={game.view.sort} onChange={(e) => setView({ sort: e.target.value as SortId })}>
              {SORTS.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.label}
                </option>
              ))}
            </select>
            <Icon name="chevronDown" />
          </label>
          <button
            type="button"
            className="picker picker-funds"
            aria-label={available > 0 ? `Funds to spend ${available}. Edit your hand` : 'Add your trade cards and treasury'}
            onClick={onFunds}
          >
            <span className="picker-label">Funds</span>
            <span className="picker-value num">{available > 0 ? available : 'Add'}</span>
            <Icon name="wallet" />
          </button>
        </div>
      )}

      {listing.items.length === 0 ? (
        <p className="empty">{emptyMessage(listing.filter, available)}</p>
      ) : (
        <ul className="adv-list">
          {listing.items.map((item) =>
            item.kind === 'building' ? (
              <SpecialBuildingRow key={SPECIAL_BUILDING_NAME} cost={item.cost} chainStart={listing.chainStarts.has(SPECIAL_BUILDING_NAME)} onOpen={() => setRules(true)} goalList={listing.filter === 'goal'} />
            ) : item.kind === 'controlled' ? (
              <ControlledBuildingRow key={item.id} id={item.id} vp={item.vp} owned={item.owned} onOpen={() => setRules(true)} goalList={listing.filter === 'goal'} />
            ) : (
            <AdvanceRow
              key={item.advance.name}
              game={game}
              advance={item.advance}
              chainStart={listing.chainStarts.has(item.advance.name)}
              onOpen={onOpen}
              goalMark={listing.filter !== 'goal'}
              action={
                listing.filter === 'goal' ? (
                  <button
                    type="button"
                    className="adv-action"
                    aria-label={`Remove ${item.advance.name} from your goal`}
                    onClick={() => dispatch({ type: 'toggleGoal', name: item.advance.name })}
                  >
                    <Icon name="close" />
                  </button>
                ) : undefined
              }
            />
            ),
          )}
        </ul>
      )}
      {rules && <BuildingSheet onClose={() => setRules(false)} />}
    </>
  );
}

function emptyMessage(filter: string, available: number) {
  if (filter === 'owned') return 'You have not bought any Advances yet.';
  if (filter === 'goal')
    return 'Your goal is empty. Add Advances with “Add to goal” in an Advance’s details.';
  if ((filter === 'affordable' || filter === 'almostAffordable') && available > 0)
    return 'Nothing fits your remaining funds.';
  return 'No Advances to show.';
}

/** A building you control, listed like an owned Advance. Its VP is what it is worth to you, and is not part of the Advances total. */
function ControlledBuildingRow({ id, vp, owned, onOpen, goalList }: { id: string; vp: number; owned: boolean; onOpen: () => void; goalList: boolean }) {
  const { dispatch } = useGame();
  const b = buildingById(id);
  if (!b) return null;
  return (
    <li className="adv owned" style={GREY_FIELD}>
      <span className="adv-field">
        <span className="coin">
          <Icon name="check" />
        </span>
      </span>
      <button type="button" className="adv-body" onClick={onOpen}>
        <span className="adv-main">
          <span className="adv-name">{b.name}</span>
          <span className="adv-tags">
            <span className="muted" style={{ fontSize: 13 }}>
              {b.civ}
            </span>
          </span>
        </span>
        <span className="adv-meta">
          <span className="adv-vp" aria-label={`${vp} victory points to you, not counted in the Advances total`}>
            {vp}
            <small>VP</small>
          </span>
          <span className="adv-price">{owned ? 'Owned' : 'Controlled'}</span>
        </span>
      </button>
      {goalList && (
        <button type="button" className="adv-action" aria-label={`Remove ${SPECIAL_BUILDING_NAME} from your goal`} onClick={() => dispatch({ type: 'toggleBuildingGoal' })}>
          <Icon name="close" />
        </button>
      )}
    </li>
  );
}

/** The Special Building, bought with the Advances. Which building it is gets chosen after the purchase. */
function SpecialBuildingRow({ cost: price, chainStart, onOpen, goalList }: { cost: number; chainStart: boolean; onOpen: () => void; goalList: boolean }) {
  const { game, dispatch } = useGame();
  const picked = game.buildings.considering;
  const own = game.buildings.civ ? buildingById(game.buildings.civ) : undefined;
  const toggle = () => dispatch({ type: 'toggleSpecialBuilding' });
  return (
    <li className={`adv${chainStart ? ' chain-start' : ''}`} style={GREY_FIELD}>
      <button type="button" className="adv-field" aria-pressed={picked} aria-label={`${picked ? 'Remove' : 'Add'} ${SPECIAL_BUILDING_NAME}, cost ${price}`} onClick={toggle}>
        <span className="coin">{price}</span>
      </button>
      <button type="button" className="adv-body" onClick={onOpen}>
        <span className="adv-main">
          <span className="adv-name">
            {game.buildings.goal && !goalList && (
              <span className="adv-goal">
                <Icon name="flag" label="On your goal:" />
              </span>
            )}
            {SPECIAL_BUILDING_NAME}
          </span>
          <span className="adv-tags">
            <span className="muted" style={{ fontSize: 13 }}>
              {own ? `${own.name} for ${own.civ}` : 'Choose the building after buying'}
            </span>
          </span>
        </span>
        <span className="adv-meta">
          <span className="adv-vp" aria-label={`${SPECIAL_BUILDING_VP.low} or ${SPECIAL_BUILDING_VP.high} victory points`}>
            {SPECIAL_BUILDING_VP.low}/{SPECIAL_BUILDING_VP.high}
            <small>VP</small>
          </span>
        </span>
      </button>
    </li>
  );
}

export function AdvanceRow({
  game,
  advance: a,
  chainStart = false,
  onOpen,
  action,
  goalMark = true,
}: {
  game: GameState;
  advance: Advance;
  chainStart?: boolean;
  onOpen: (n: string) => void;
  /** A button at the end of the row, such as adding or removing it from the goal. */
  action?: ReactNode;
  /** Flag the row when it is on the goal (not needed in the goal list itself). */
  goalMark?: boolean;
}) {
  const { dispatch } = useGame();
  const owned = game.owned.includes(a.name);
  const goal = goalMark && !owned && onGoal(game, a.name);
  const barred = !owned && isBarred(game, a.name);
  const picked = game.considering.includes(a.name);
  const c = cost(game, a);
  const discount = a.price - c;
  const fromChain = chainDiscount(game, a);
  const credits = COLORS.filter((col) => a.credits[col]);
  const bonuses = cardBonuses(a);
  const worse = owned ? new Set<string>() : worsenedCalamities(game);
  const classes = ['adv', owned && 'owned', barred && 'barred', chainStart && 'chain-start'].filter(Boolean).join(' ');

  return (
    <li className={classes} style={advanceColors(a)}>
      <button
        type="button"
        className="adv-field"
        aria-pressed={owned || picked}
        disabled={owned || barred}
        aria-label={owned ? `${a.name}, owned` : barred ? `${a.name} needs 10 credits in one color` : `${picked ? 'Remove' : 'Add'} ${a.name}, cost ${c}`}
        onClick={() => dispatch({ type: 'toggleConsider', name: a.name })}
      >
        <span className="coin">{owned ? <Icon name="check" /> : barred ? <Icon name="lock" /> : c}</span>
      </button>
      <button type="button" className="adv-body" onClick={() => onOpen(a.name)}>
        <span className="adv-main">
          <span className="adv-name">
            {goal && (
              <span className="adv-goal">
                <Icon name="flag" label="On your goal:" />
              </span>
            )}
            {a.name}
          </span>
          {(credits.length > 0 || bonuses.length > 0 || a.calamities.length > 0) && (
            <span className="adv-tags">
              {(credits.length > 0 || bonuses.length > 0) && (
                <span className="adv-credits">
                  {credits.map((col) => (
                    <span key={col} className={`adv-credit c-${col}`} aria-label={`${COLOR_NAMES[col]} credit ${a.credits[col]}`}>
                      {a.credits[col]}
                    </span>
                  ))}
                  {bonuses.map((b) => (
                    <span key={b.text} className={`adv-credit adv-bonus ${b.kind}`} aria-label={b.label}>
                      {b.text}
                    </span>
                  ))}
                </span>
              )}
              {a.calamities.map((i) => {
                const mitigates = i.direction === 'advantage' && worse.has(i.calamity);
                return (
                  <span
                    key={i.calamity}
                    className={`tag tag-${i.direction}${mitigates ? ' tag-mitigates' : ''}`}
                    title={mitigates ? `Offsets the ${i.calamity} penalty from Advances you own` : undefined}
                  >
                    <Icon name={i.direction === 'advantage' ? 'plus' : 'minus'} />
                    {i.calamity}
                  </span>
                );
              })}
            </span>
          )}
        </span>
        <span className="adv-meta">
          <span className="adv-vp">
            {a.vp}
            <small>VP</small>
          </span>
          {owned ? (
            <span className="adv-price">Owned</span>
          ) : (
            discount > 0 && (
              <span className="adv-price">
                {fromChain > 0 && <span className="adv-chain">{a.prev}</span>}
                <span className="adv-discount">−{discount}</span>
              </span>
            )
          )}
        </span>
      </button>
      {action}
    </li>
  );
}

export function Cart() {
  const { game, dispatch } = useGame();
  const [paying, setPaying] = useState(false);
  const summary = costSummary(game);
  const building = summary.building;
  if (summary.lines.length === 0 && !building) return null;
  const available = funds(game);
  const remaining = available - summary.total;
  // A free pick costs nothing; otherwise Buy needs enough funds.
  const short = game.freePick ? 0 : Math.max(0, -remaining);
  const spend = game.freePick || short > 0 ? null : suggestSpend(game);
  const plan = spend ? reviewSpend(game, spend) : null;
  const paidWith = spend ? spendText(spend) : '';
  const notes: string[] = [];
  for (const l of summary.lines) {
    if (l.advance.bonus) notes.push(l.advance.bonus);
    if (l.advance.warningTFA && COLORS.some((c) => game.credits[c] < 10))
      notes.push('Your credit exchange choices with The Four Arts will be limited.');
  }

  return (
    <section className="cart" aria-label="Advances you are considering">
      <div className="cart-items">
        {summary.lines.map((l) => (
          <span key={l.advance.name} className="cart-item" style={advanceColors(l.advance)}>
            <span className="cart-field">
              <b className="mini-coin num">{l.free ? 'Free' : l.cost}</b>
            </span>
            <span className="cart-name">{l.advance.name}</span>
            <button type="button" aria-label={`Remove ${l.advance.name}`} onClick={() => dispatch({ type: 'toggleConsider', name: l.advance.name })}>
              <Icon name="close" />
            </button>
          </span>
        ))}
        {building && (
          <span className="cart-item cart-building">
            <span className="cart-field">
              <b className="mini-coin num">{building.cost}</b>
            </span>
            <span className="cart-name">{SPECIAL_BUILDING_NAME}</span>
            <button type="button" aria-label={`Remove ${SPECIAL_BUILDING_NAME}`} onClick={() => dispatch({ type: 'toggleSpecialBuilding' })}>
              <Icon name="close" />
            </button>
          </span>
        )}
      </div>
      <div className="cart-row">
        <div className="cart-total">
          <strong>{summary.total}</strong> <span className="sub">total</span>
          <div className="sub">
            {summary.libraryDiscount > 0 && <>Library saves {summary.libraryDiscount}. </>}
            {!game.freePick && (
              <span className={short > 0 ? 'bad' : undefined}>{short > 0 ? `${short} short of funds` : `${remaining} to spare`}</span>
            )}
          </div>
        </div>
        <button
          type="button"
          className="btn"
          onClick={() => {
            dispatch({ type: 'clearConsider' });
            if (building) dispatch({ type: 'toggleSpecialBuilding' });
          }}
        >
          Clear
        </button>
        <button
          type="button"
          className={`btn btn-primary btn-buy${short > 0 ? ' btn-short' : ''}`}
          onClick={() => {
            if (game.freePick) dispatch({ type: 'buy' });
            else if (short > 0) {
              if (window.confirm(`You are ${short} short of funds. Buy anyway? Nothing will be taken from your hand or treasury, so adjust them afterwards.`))
                dispatch({ type: 'buy', force: true });
            } else setPaying(true);
          }}
        >
          {game.freePick ? 'Take' : `Buy ${summary.lines.length + (building ? 1 : 0)}`}
        </button>
      </div>
      {paidWith && <p className="cart-pay">Pay with {paidWith}</p>}
      {plan && plan.left > plan.limit && (
        <p className="cart-pay bad">
          Your hand would have {plan.left} cards; the limit is {plan.limit}.
        </p>
      )}
      {(notes.length > 0 || !game.freePick) && (
        <p className="cart-warn">
          {notes.join(' ')}
          {!game.freePick && notes.length === 0 && 'Buy once per turn: add everything you want first.'}
        </p>
      )}
      {paying && <PaySheet onClose={() => setPaying(false)} />}
    </section>
  );
}
