import { useState } from 'react';
import { buildingById, commodityById, setValue, type Commodity } from '../data';
import { Sheet } from '../components/Sheet';
import { Stepper } from '../components/ui';
import { costSummary } from '../engine/selectors';
import { reviewSpend, suggestSpend, type Spend } from '../engine/spend';
import { useGame } from '../state/store';

/** "2 Fish, Treasury 14": what a payment turns in, or an empty string for nothing. */
export function spendText(spend: Spend): string {
  return [
    ...Object.entries(spend.cards)
      .filter(([, n]) => n > 0)
      .map(([id, n]) => `${n} ${commodityById(id)?.name ?? id}`),
    ...(spend.treasury > 0 ? [`Treasury ${spend.treasury}`] : []),
  ].join(', ');
}

/** Confirm a purchase: what is spent and what is kept, starting from the suggestion. */
export function PaySheet({ onClose }: { onClose: () => void }) {
  const { game, dispatch } = useGame();
  const [spend, setSpend] = useState(() => suggestSpend(game));
  const [changed, setChanged] = useState(false);
  const paid = reviewSpend(game, spend);
  const { total } = costSummary(game);
  const { hand, held, treasury } = game.funding;
  const multiplier = paid.breakdown.treasuryMultiplier;
  const items = Object.entries(hand)
    .map(([id, n]) => ({ c: commodityById(id), n }))
    .filter((x): x is { c: Commodity; n: number } => !!x.c && x.n > 0)
    .sort((a, b) => a.c.value - b.c.value || a.c.name.localeCompare(b.c.name));

  // Changing cards re-works the treasury to whatever is still owed.
  const setCards = (id: string, count: number) => {
    const cards = { ...spend.cards, [id]: count };
    const owed = reviewSpend(game, { cards, treasury: 0 }).short;
    setSpend({ cards, treasury: Math.min(treasury, Math.ceil(owed / multiplier)) });
    setChanged(true);
  };

  return (
    <Sheet
      title="Confirm purchase"
      subtitle={`Cost ${total}`}
      onClose={onClose}
      footer={
        <>
          <button type="button" className="btn" onClick={onClose}>
            Cancel
          </button>
          <button
            type="button"
            className="btn btn-primary"
            disabled={!paid.ok}
            onClick={() => {
              dispatch({ type: 'buy', spend });
              onClose();
            }}
          >
            Buy
          </button>
        </>
      }
    >
      <div className="funds-total pay-total" aria-live="polite">
        <div className="funds-total-row">
          <span>Spending</span>
          <strong>{paid.cards + paid.treasuryValue}</strong>
        </div>
        <div className="funds-total-sub">
          cards {paid.cards} + treasury {paid.treasuryValue} for a cost of {total}
          {paid.over > 0 && <> · {paid.over} over, no change given</>}
        </div>
        {paid.short > 0 && <p className="bad pay-problem">{paid.short} short. Spend more cards or treasury.</p>}
        <p className={`pay-hand${paid.left > paid.limit ? ' bad' : ''}`}>
          Cards left in hand: <b className="num">{paid.left}</b> of {paid.limit} allowed
          {paid.left > paid.limit && <>. Spend {paid.left - paid.limit} more.</>}
        </p>
      </div>

      {(treasury > 0 || items.length > 0) && (
        <ul className="rows pay-list">
          {treasury > 0 && (
            <li className="pay-row">
              <span className="row-main">
                <span className="row-title">Treasury</span>
                <span className="hand-worth">
                  keep <b className="num">{treasury - spend.treasury}</b>
                  {multiplier === 2 && <> · counts double</>}
                </span>
              </span>
              <span className="pay-spend">
                <span className="pay-label">Spend</span>
                <Stepper
                  editable
                  label="treasury to spend"
                  value={spend.treasury}
                  min={0}
                  max={treasury}
                  onChange={(n) => {
                    setSpend({ ...spend, treasury: n });
                    setChanged(true);
                  }}
                />
              </span>
            </li>
          )}
          {items.map(({ c, n }) => {
            const out = spend.cards[c.id] ?? 0;
            return (
              <li key={c.id} className="pay-row">
                <span className="stack-num card-tile" style={{ background: c.color, color: c.onColor }} aria-label={`Face value ${c.value}`}>
                  {c.value}
                </span>
                <span className="row-main">
                  <span className="row-title">{c.name}</span>
                  <span className="hand-worth">
                    keep <b className="num">{n - out}</b> of {n} (worth {setValue(c.value, n - out)}){held.includes(c.id) && ' · marked Kept'}
                  </span>
                </span>
                <span className="pay-spend">
                  <span className="pay-label">Spend</span>
                  <Stepper label={`${c.name} cards to spend`} value={out} min={0} max={n} onChange={(count) => setCards(c.id, count)} />
                </span>
              </li>
            );
          })}
        </ul>
      )}

      {(paid.heritage || paid.buildings.length > 0) && (
        <p className="pay-note">
          Also gives up {[...(paid.heritage ? ['Cultural Heritage'] : []), ...paid.buildings.map((id) => buildingById(id)?.name ?? id)].join(', ')}.
        </p>
      )}
      {changed && (
        <button
          type="button"
          className="btn btn-quiet"
          onClick={() => {
            setSpend(suggestSpend(game));
            setChanged(false);
          }}
        >
          Reset to suggested
        </button>
      )}
    </Sheet>
  );
}
