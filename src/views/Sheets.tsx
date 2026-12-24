import { useState } from 'react';
import type { Calamity, Credits, SpecialBuilding } from '../data';
import { BLOCKS, buildingById, buildingCost, buildingsIn, COLOR_NAMES, COLORS, ERAS, nationByName, nationsByAst, nationsIn, nationsOnSide, rulesFor, seatGame, SPECIAL_BUILDING_VP } from '../data';
import { choiceCanTap, choicePrompt, choiceReady, choiceTap } from '../engine/credits';
import { isBarred, losesAdvances, zeroCredits } from '../engine/game';
import { calamityDescription, chainDiscount, combinedNote, cost, creditFor, potentialCities } from '../engine/selectors';
import { calamityEffect, resolveOrder } from '../engine/calamities';
import { Icon } from '../components/Icon';
import { Sheet } from '../components/Sheet';
import { buildingPoints } from '../engine/selectors';
import { advanceColors, colorNames, CreditPills, GREY_FIELD, NationList, nationStyle, RulesText } from '../components/ui';
import { nationChoices } from '../shared/lobby';
import { errorText, useShared } from '../state/shared';
import { useGame } from '../state/store';
import { CitiesField, PopulationField, usePlayerNation } from './BoardFields';

// --------------------------------------------------------------- advance

export function AdvanceSheet({ name, onClose, onNavigate }: { name: string; onClose: () => void; onNavigate: (name: string) => void }) {
  const { game, dispatch } = useGame();
  const a = rulesFor(game.block).byName.get(name)!;
  const owned = game.owned.includes(a.name);
  const picked = game.considering.includes(a.name);
  const barred = !owned && isBarred(game, a.name);
  const goal = game.goal.includes(a.name);
  const c = cost(game, a);
  const fromCredits = Math.min(a.price, creditFor(game, a));
  const fromChain = chainDiscount(game, a);

  return (
    <Sheet
      title={a.name}
      subtitle={`${colorNames(a)} · ${a.vp} VP · price ${a.price}`}
      band={advanceColors(a)}
      onClose={onClose}
      footer={
        owned ? (
          <span className="muted" style={{ margin: 'auto' }}>
            <Icon name="check" /> You own this Advance
          </span>
        ) : (
          <>
            <button
              type="button"
              className="btn btn-goal"
              aria-pressed={goal}
              onClick={() => dispatch({ type: 'toggleGoal', name: a.name })}
            >
              <Icon name="flag" />
              {goal ? 'On goal' : 'Add to goal'}
            </button>
            <button
              type="button"
              className={`btn ${picked ? '' : 'btn-primary'}`}
              disabled={barred}
              onClick={() => {
                dispatch({ type: 'toggleConsider', name: a.name });
                onClose();
              }}
            >
              {picked ? 'Remove from purchase' : barred ? 'Needs 10 credits in one color' : `Consider buying for ${c}`}
            </button>
          </>
        )
      }
    >
      {!owned && (
        <div className="section">
          <div className="facts">
            <div className="fact">
              <div className="label">Your cost</div>
              <div className="value">{c}</div>
            </div>
            <div className="fact">
              <div className="label">Credits</div>
              <div className="value">{fromCredits ? `−${fromCredits}` : 0}</div>
            </div>
            <div className="fact">
              <div className="label">Chain discount</div>
              <div className="value">{fromChain ? `−${fromChain}` : 0}</div>
            </div>
          </div>
        </div>
      )}

      {a.description && (
        <div className="section prose">
          <h3>Effect</h3>
          <RulesText html={a.description} />
        </div>
      )}

      {a.trade && (
        <div className="section prose">
          <h3>Trade cards</h3>
          {typeof a.trade === 'string' ? (
            <RulesText html={a.trade} />
          ) : (
            a.trade.map((t) => (
              <RulesText key={t.stack} html={`Buy cards from stack ${t.stack} for ${t.tokens} tokens each.${t.extra ? ` ${t.extra}` : ''}`} />
            ))
          )}
        </div>
      )}

      {a.special && (
        <div className="section prose">
          <h3>Special ability · after calamities</h3>
          <p>{a.special}</p>
        </div>
      )}

      {combinedNote(game, a.name) && (
        <div className="section prose">
          <h3>With The Silk Road</h3>
          <p>{combinedNote(game, a.name)}</p>
        </div>
      )}

      {a.bonus && (
        <div className="section prose">
          <h3>On purchase</h3>
          <p>{a.bonus}</p>
        </div>
      )}

      {a.calamities.length > 0 && (
        <div className="section">
          <h3>Calamities</h3>
          <ul className="effects">
            {a.calamities.map((i) => (
              <li key={i.calamity}>
                <span className={`effect-dot ${i.direction}`} aria-hidden>
                  <Icon name={i.direction === 'advantage' ? 'plus' : 'minus'} />
                </span>
                <span className="who">
                  {i.calamity} <span className="visually-hidden">({i.direction})</span>
                </span>
                <span className="what">{i.effect}.</span>
              </li>
            ))}
          </ul>
        </div>
      )}

      <div className="section">
        <h3>Gives credits</h3>
        <CreditPills credits={a.credits} />
      </div>

      {(a.prev || a.next) && (
        <div className="section">
          <h3>Strategic chain</h3>
          <div className="chain-nav">
            {a.prev ? (
              <button type="button" className="link-btn" onClick={() => onNavigate(a.prev!)}>
                <Icon name="chevronLeft" /> {a.prev}
              </button>
            ) : (
              <span />
            )}
            {a.next && (
              <button type="button" className="link-btn" onClick={() => onNavigate(a.next!)}>
                {a.next} <Icon name="chevronRight" />
              </button>
            )}
          </div>
        </div>
      )}
    </Sheet>
  );
}

// -------------------------------------------------------------- calamity

const CATEGORY = { minor: 'Minor', tradeable: 'Major · tradeable', nontradeable: 'Major · non-tradeable' };

export function CalamitySheet({ name, onClose, onOpenAdvance }: { name: string; onClose: () => void; onOpenAdvance: (n: string) => void }) {
  const { game, dispatch } = useGame();
  const c: Calamity = rulesFor(game.block).calamities.find((x) => x.name === name)!;
  const picked = game.calamities.includes(c.name);
  return (
    <Sheet
      title={c.name}
      subtitle={`Stack ${c.stack} · ${CATEGORY[c.category]}`}
      onClose={onClose}
      footer={
        <button
          type="button"
          className={`btn ${picked ? '' : 'btn-primary'}`}
          style={{ marginLeft: 'auto' }}
          onClick={() => {
            dispatch({ type: 'toggleCalamity', name: c.name });
            onClose();
          }}
        >
          {picked ? 'Remove from calamities to resolve' : 'Add to calamities to resolve'}
        </button>
      }
    >
      <CalamityDetails c={c} />
      {c.advances.length > 0 && (
        <div className="section">
          <h3>Advances that change it</h3>
          <ul className="effects">
            {c.advances.map((i) => {
              const owned = game.owned.includes(i.advance);
              return (
                <li key={i.advance} style={{ opacity: owned ? 1 : 0.7 }}>
                  <span className={`effect-dot ${i.direction}`} aria-hidden>
                    <Icon name={i.direction === 'advantage' ? 'plus' : 'minus'} />
                  </span>
                  <span className="who">
                    <button type="button" className="link-btn" style={{ padding: 0 }} onClick={() => onOpenAdvance(i.advance)}>
                      {i.advance}
                    </button>
                    {owned && <span className="badge" style={{ marginLeft: 6 }}>Owned</span>}
                  </span>
                  <span className="what">{i.effect}.</span>
                </li>
              );
            })}
          </ul>
        </div>
      )}
    </Sheet>
  );
}

/** The calamity's text, what it does to you with your Advances, and who else it involves. */
function CalamityDetails({ c }: { c: Calamity }) {
  const { game } = useGame();
  return (
    <>
      <div className="section prose">
        <RulesText html={calamityDescription(game, c)} />
      </div>
      <YourEffect c={c} />
      {c.otherBlock && c.category !== 'minor' && (
        <p className="muted section" style={{ fontSize: 13 }}>
          This one comes from another block’s cards. None of your block’s Advances change it.
        </p>
      )}
      {(c.secondaryVictims || c.beneficiary) && (
        <div className="section">
          <div className="row-meta">
            {c.secondaryVictims && <span className="badge">Secondary victims</span>}
            {c.beneficiary === 'trader' && <span className="badge">Beneficiary: the player who traded it</span>}
            {c.beneficiary === 'mostCitiesInStock' && <span className="badge">Beneficiary: most cities in stock</span>}
          </div>
        </div>
      )}
    </>
  );
}

const TONE_CLASS = { better: 'good', worse: 'bad', normal: '' };
const TONE_WORD = { better: 'better than normal', worse: 'worse than normal', normal: '' };

/** The calamity's numbers with the Advances you own: green where they help, red where they hurt. */
function YourEffect({ c }: { c: Calamity }) {
  const { game } = useGame();
  const { values, notes } = calamityEffect(game, c);
  if (values.length === 0 && notes.length === 0) return null;
  return (
    <div className="section">
      <h3>For you</h3>
      <ul className="effect-values">
        {values.map((v) => (
          <li key={v.label}>
            <span className="ev-label">
              {v.label}
              {v.changes.length > 0 && (
                <span className="ev-why">
                  {v.changes.map((x) => `${x.advance} ${x.delta > 0 ? '+' : '−'}${Math.abs(x.delta)}`).join(', ')}
                </span>
              )}
            </span>
            <span className={`ev-value num ${TONE_CLASS[v.tone]}`}>
              {v.text}
              {v.tone !== 'normal' && <span className="visually-hidden"> ({TONE_WORD[v.tone]})</span>}
              {v.tone !== 'normal' && <span className="ev-base">normally {v.baseText}</span>}
            </span>
          </li>
        ))}
        {notes.map((n) => (
          <li key={n.advance} className="ev-note">
            <span className="ev-label">
              <span className={TONE_CLASS[n.tone]}>{n.text}.</span>
              <span className="ev-why">{n.advance}</span>
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
}

// ------------------------------------------------------ resolve calamities

/** Steps through the drawn calamities in the order they are resolved. */
/** Once every calamity is resolved: the cities and population they leave you with. */
function AfterCalamitiesSheet({ onClose }: { onClose: () => void }) {
  const { game } = useGame();
  const unsupported = potentialCities(game).lacking;
  return (
    <Sheet
      title="After calamities"
      subtitle="Set what's left on the map"
      onClose={onClose}
      footer={
        <button type="button" className="btn btn-primary btn-block" onClick={onClose}>
          Done
        </button>
      }
    >
      <div className="section">
        <CitiesField />
        <PopulationField />
        {unsupported && <p className="bad field-problem">You don't have enough population to support your cities.</p>}
      </div>
    </Sheet>
  );
}

export function ResolveSheet({ onClose }: { onClose: () => void }) {
  const { game, dispatch } = useGame();
  const [order] = useState(() => resolveOrder(game, game.calamities));
  const [step, setStep] = useState(0);
  const [after, setAfter] = useState(false);
  if (after) return <AfterCalamitiesSheet onClose={onClose} />;
  const c = order[step];
  if (!c) return null;
  const last = step === order.length - 1;
  return (
    <Sheet
      title={c.name}
      subtitle={`${step + 1} of ${order.length} · Stack ${c.stack} · ${CATEGORY[c.category]}`}
      onClose={onClose}
      footer={
        <>
          <button type="button" className="btn" disabled={step === 0} onClick={() => setStep(step - 1)}>
            <Icon name="chevronLeft" />
            Back
          </button>
          <button
            type="button"
            className="btn btn-primary"
            style={{ marginLeft: 'auto' }}
            onClick={() => {
              if (!last) return setStep(step + 1);
              dispatch({ type: 'clearCalamities' });
              setAfter(true);
            }}
          >
            {last ? 'Done' : `Next: ${order[step + 1].name}`}
            {!last && <Icon name="chevronRight" />}
          </button>
        </>
      }
    >
      <ol className="resolve-steps" aria-label="Order to resolve">
        {order.map((x, i) => (
          <li
            key={x.name}
            className={`cat-${x.category}`}
            aria-current={i === step ? 'step' : undefined}
            ref={i === step ? (el) => el?.scrollIntoView({ block: 'nearest', inline: 'nearest' }) : undefined}
          >
            <button type="button" onClick={() => setStep(i)} className={i < step ? 'done' : undefined}>
              <span className="stack-num">{i < step ? <Icon name="check" /> : x.stack}</span>
              <span className="resolve-name">{x.name}</span>
            </button>
          </li>
        ))}
      </ol>
      <CalamityDetails c={c} />
    </Sheet>
  );
}

// -------------------------------------------------------- credit choice

export function CreditChoiceSheet() {
  const { game } = useGame();
  const head = game.queue[0];
  if (head?.kind === 'building') return <BuildingChoice key={`building:${game.queue.length}`} />;
  if (head?.kind !== 'choice') return null;
  // Keyed so each queued choice starts from a clean slate.
  return <CreditChoice key={`${game.queue.length}:${head.source}`} />;
}

function CreditChoice() {
  const { game, dispatch } = useGame();
  const head = game.queue[0] as Extract<(typeof game.queue)[number], { kind: 'choice' }>;
  const [delta, setDelta] = useState<Credits>(zeroCredits);
  const ready = choiceReady(head.amount, delta);
  const title = head.amount === '10for40' || head.amount === '10for10' ? 'Exchange credits' : 'Choose extra credits';

  return (
    <Sheet
      title={title}
      subtitle={`From ${head.source}`}
      onClose={head.cancelable ? () => dispatch({ type: 'cancelChoice' }) : undefined}
      footer={
        <>
          <button type="button" className="btn" onClick={() => setDelta(zeroCredits())}>
            Reset
          </button>
          <button
            type="button"
            className="btn btn-primary"
            disabled={!ready}
            onClick={() => dispatch({ type: 'resolveChoice', delta })}
          >
            Done
          </button>
        </>
      }
    >
      <p className="prose" style={{ marginBottom: 14 }}>
        {choicePrompt(head.amount)}
      </p>
      <div className="chooser">
        {COLORS.map((c) => (
          <button
            key={c}
            type="button"
            className={`c-${c}`}
            disabled={!choiceCanTap(head.amount, game.credits, delta, c)}
            onClick={() => setDelta(choiceTap(head.amount, game.credits, delta, c))}
          >
            <span className="name">{COLOR_NAMES[c]}</span>
            <span className={`delta ${delta[c] < 0 ? 'bad' : ''}`}>{delta[c] > 0 ? `+${delta[c]}` : delta[c]}</span>
            <span className="have">have {game.credits[c]}</span>
          </button>
        ))}
      </div>
    </Sheet>
  );
}

// ---------------------------------------------------------------- nation

/** Choose your nation, listed in A.S.T. order, each on its token color. */
/**
 * Choosing your nation, at any time until your turn 1 ends. In a shared game the choice goes to the
 * table: nations others have are left out, and a phone without one can choose whatever the turn.
 * `onPicked` runs once a nation is chosen; without it the sheet closes.
 */
export function NationSheet({ onClose, onPicked = onClose, subtitle = 'In A.S.T. order' }: { onClose?: () => void; onPicked?: () => void; subtitle?: string }) {
  const { game, dispatch } = useGame();
  const { seat, view, choose } = useShared();
  const nation = usePlayerNation();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const table = seat && view?.code === seat.code && view.status === 'active' ? view : null;
  const endedHere = game.ended?.turn === game.turn;

  if (table && nation && (game.turn > 1 || endedHere))
    return (
      <Sheet title={`You are ${nation}`} subtitle={`Game ${table.code}`} onClose={onClose}>
        {game.turn === 1 ? (
          <p>You’ve ended turn 1. To change your nation, undo that on the Game tab while the table is still waiting.</p>
        ) : (
          <>
            <p>In a shared game, nations can’t change after turn 1.</p>
            <p className="muted">
              {seat!.host
                ? 'If yours is wrong, end this game and create another. Your Advances and credits stay on this phone.'
                : 'If yours is wrong, ask the host to remove you on their Game tab, then join again with the code. Your Advances and credits stay on this phone.'}
            </p>
          </>
        )}
      </Sheet>
    );

  // Alone, a nation that keeps your cards can be put right at any time; swapping cards is for turn 1.
  const nations = table
    ? nationChoices(table, seat!, false)
    : nationsByAst(nation && game.turn > 1 ? nationsOnSide(game.block, game.playerCount) : nationsIn(game.block, game.playerCount));
  const others = table ? table.standings.filter((r) => r.seat !== seat!.seat) : [];

  const pick = async (n: SpecialBuilding) => {
    if (busy) return;
    if (n.civ !== nation && losesAdvances(game, n.id)) {
      const cards = BLOCKS[seatGame(game.block, game.playerCount, n.civ)].rules === 'fe' ? 'The Far East’s' : 'The West and The East’s';
      if (!window.confirm(`${n.civ} buys ${cards} Civilization Advances. The Advances and credits you’ve recorded are cleared; your board, treasury and trade cards stay. Continue?`)) return;
    }
    if (!table) {
      dispatch({ type: 'setNation', civ: n.id });
      onPicked?.();
      return;
    }
    if (n.civ === nation) {
      onPicked?.();
      return;
    }
    setBusy(true);
    setError(null);
    try {
      await choose(n.civ);
      onPicked?.();
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Sheet title="Choose nation" subtitle={subtitle} onClose={onClose}>
      {BLOCKS[game.block].sides && <p className="hint nation-note">Your nation decides which Civilization Advances you buy.</p>}
      {error && (
        <p className="shared-error" role="alert">
          {error}
        </p>
      )}
      <div aria-busy={busy}>
        <NationList nations={nations} selected={nation ? nationByName(nation)?.id : undefined} onPick={(n) => void pick(n)} label={table ? 'Nations still free' : 'Nation'} />
      </div>
      {others.length > 0 && <p className="hint lobby-taken">Taken: {others.map((r) => `${r.nation} (${r.name})`).join(', ')}</p>}
    </Sheet>
  );
}

// ------------------------------------------------------------------- era

export function EraSheet({ onClose }: { onClose: () => void }) {
  const { game, dispatch } = useGame();
  return (
    <Sheet title="Choose era" subtitle="Where your marker is on the A.S.T." onClose={onClose}>
      <ul className="nation-list">
        {ERAS.map((e) => (
          <li key={e.id}>
            <button
              type="button"
              className="nation-option era-option"
              aria-pressed={game.buildings.era === e.id}
              onClick={() => {
                dispatch({ type: 'setBuildings', buildings: { era: e.id } });
                onClose();
              }}
            >
              <span className="nation-ast">{e.abbr}</span>
              <span className="nation-name">{e.name}</span>
              <span className="muted num">Special Building {e.cost}</span>
              {game.buildings.era === e.id && <Icon name="check" />}
            </button>
          </li>
        ))}
      </ul>
    </Sheet>
  );
}

// -------------------------------------------------------- building choice

/** After buying the Special Building: which one it is, with your own nation's selected. */
function BuildingChoice() {
  const { game, dispatch } = useGame();
  const b = game.buildings;
  const era = ERAS.find((e) => e.id === b.era)!;
  const available = nationsByAst(buildingsIn(game.block, game.playerCount)).filter((x) => !b.controlled.includes(x.id));
  const own = b.civ && available.some((x) => x.id === b.civ) ? b.civ : '';
  const [picked, setPicked] = useState('');
  const [settingEra, setSettingEra] = useState(false);
  const pick = picked || own;
  const civ = b.civ ? buildingById(b.civ) : undefined;

  // Your nation comes first: it sets which building is suggested.
  if (!civ) return <NationSheet subtitle="Choose your nation before you pick your building" />;

  return (
    <>
      <Sheet
        title="Choose your Special Building"
        subtitle={`Paid ${buildingCost(b.era)} in the ${era.name}`}
        footer={
          <button type="button" className="btn btn-primary" disabled={!pick} onClick={() => dispatch({ type: 'chooseBuilding', id: pick })}>
            Build it
          </button>
        }
      >
        <div className="section">
          <p className="prose">
            Your nation is <b>{civ.civ}</b>.{own ? ' Its building is selected.' : ''}
          </p>
          <div className="building-actions">
            <button type="button" className="btn" onClick={() => setSettingEra(true)}>
              Era: {era.abbr}. Change
            </button>
          </div>
        </div>
        <ul className="nation-list">
          {available.map((n) => (
            <li key={n.id}>
              <button type="button" className="nation-option" style={nationStyle(n.color)} aria-pressed={pick === n.id} onClick={() => setPicked(n.id)}>
                <span className="nation-name">
                  {n.name} <small>{n.civ}</small>
                </span>
                {pick === n.id && <Icon name="check" />}
              </button>
            </li>
          ))}
        </ul>
      </Sheet>
      {settingEra && <EraSheet onClose={() => setSettingEra(false)} />}
    </>
  );
}

// -------------------------------------------------------- building rules

/** The Special Building's card, laid out like an Advance's: cost, effect, and goal and purchase buttons. */
export function BuildingSheet({ onClose }: { onClose: () => void }) {
  const { game, dispatch } = useGame();
  const b = game.buildings;
  const points = buildingPoints(game);
  const civ = b.civ ? buildingById(b.civ) : undefined;
  const price = buildingCost(b.era);
  const picked = b.considering;
  const has = !!b.owned;

  return (
    <Sheet
      title="Special Building"
      subtitle={`Special · ${SPECIAL_BUILDING_VP.low}/${SPECIAL_BUILDING_VP.high} VP · price ${price}`}
      band={GREY_FIELD}
      onClose={onClose}
      footer={
        has ? (
          <span className="muted" style={{ margin: 'auto' }}>
            <Icon name="check" /> You own a Special Building
          </span>
        ) : (
          <>
            <button type="button" className="btn btn-goal" aria-pressed={b.goal} onClick={() => dispatch({ type: 'toggleBuildingGoal' })}>
              <Icon name="flag" />
              {b.goal ? 'On goal' : 'Add to goal'}
            </button>
            <button
              type="button"
              className={`btn ${picked ? '' : 'btn-primary'}`}
              disabled={!!game.freePick}
              onClick={() => {
                dispatch({ type: 'toggleSpecialBuilding' });
                onClose();
              }}
            >
              {picked ? 'Remove from purchase' : `Consider buying for ${price}`}
            </button>
          </>
        )
      }
    >
      {!has && (
        <div className="section">
          <div className="facts">
            <div className="fact">
              <div className="label">Your cost</div>
              <div className="value">{price}</div>
            </div>
          </div>
        </div>
      )}

      <div className="section prose buildings-rules">
        <h3>Effect</h3>
        <p>
          <b>VP:</b> 2 for owning a building{points && ` (${points.owned})`}, 1 for each you control{points && ` (${points.controlled})`}, and 2 more for
          controlling {civ ? `the ${civ.name}` : 'your civilization’s'}
          {points && ` (${points.historic})`}. Ties go first to whoever owns and controls their civilization’s building, then to whoever owns one.
        </p>
        <p>
          <b>Tax:</b> each building you control pays tax as if it were a city.
        </p>
        <p>
          <b>Population:</b> a city with a building supports 1 more token; an area without a city and a limit of 1 or 2 holds 1 more.
        </p>
        <p>
          <b>Calamities:</b> sacrifice the building you own and control to prevent up to 10 damage, the reduction of up to 2 cities, or 1 step of
          Regression, against one calamity.
        </p>
        <p>
          <b>Trade:</b> sacrifice any you control as 1 card each of incomplete sets when buying (on the Trade tab).
        </p>
      </div>
    </Sheet>
  );
}
