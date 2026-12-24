import { describe, expect, it } from 'vitest';
import { BLOCKS, blockParts, buildingsIn, nationsByAst, commoditiesFor, commodityById, contrastRatio, nationByName, nationsIn, RULES, rulesFor, sameGame, SPECIAL_BUILDINGS, TOP_BLOCKS } from '../data';
import { choiceReady, choiceTap } from './credits';
import type { GameState } from './game';
import { heritageOffer, loadBuildings, loadFunding, loadHeritage, loadGoal, loadView, newGame, playerCountLabel, reducer, zeroCredits, losesAdvances } from './game';
import { handLimit, reviewSpend, suggestSpend } from './spend';
import { astStatus, bestSubstitution, buildingPoints, cost, costSummary, funds, fundsBreakdown, goalProgress, mapFromStock, potentialCities, tokenCount, specialAbilities, tradeCardCost, victoryPoints, visibleAdvances, worsenedCalamities } from './selectors';

const adv = (s: GameState, n: string) => rulesFor(s.block).byName.get(n)!;
const consider = (s: GameState, ...names: string[]) => names.reduce((g, name) => reducer(g, { type: 'toggleConsider', name }), s);
/** Buy with whatever is in hand, or, for tests that aren't about paying, with treasury to spare. */
const checkout = (s: GameState) => {
  if (s.freePick || funds(s) >= costSummary(s).total) return reducer(s, { type: 'buy' });
  const rich = reducer({ ...s, funding: { ...s.funding, treasury: 999 } }, { type: 'buy' });
  return { ...rich, funding: s.funding };
};
const buy = (s: GameState, ...names: string[]) => checkout(consider(s, ...names));

describe('data', () => {
  it('gives every commodity card its printed colour', () => {
    for (const [block, players] of [['west', 15], ['east', 9], ['mega', 9], ['fareast', 10]] as const) {
      for (const c of commoditiesFor(block, players)) {
        expect(c.color, c.id).toMatch(/^#[0-9a-f]{6}$/);
        // The colour shows behind the large bold face value only, so the large-text contrast bar applies.
        expect(contrastRatio(c.color, c.onColor), c.id).toBeGreaterThanOrEqual(3);
      }
    }
  });

  it('links every advance into a chain of three', () => {
    for (const rules of Object.values(RULES)) {
      const counts = new Map<number, number>();
      for (const a of rules.advances) {
        expect(a.chain).toBeGreaterThan(0);
        counts.set(a.chain, (counts.get(a.chain) ?? 0) + 1);
      }
      expect([...counts.values()].every((n) => n === 3)).toBe(true);
    }
  });

  it('has the expected card counts', () => {
    expect(RULES.we.advances).toHaveLength(51);
    expect(RULES.fe.advances).toHaveLength(45);
    expect(RULES.we.calamities).toHaveLength(24);
  });
});

describe('setup', () => {
  it('gives starting credits by player count', () => {
    expect(newGame('west', 5).credits.red).toBe(10);
    expect(newGame('west', 6).credits.blue).toBe(5);
    expect(newGame('west', 0).credits.blue).toBe(0);
    for (const n of [7, 9, 10, 13, 15]) expect(newGame('west', n).credits.blue).toBe(0); // 7–8 up to 15–18, apart from 12
    expect(newGame('west', 12).credits.blue).toBe(5);
    expect([6, 7, 9].map((n) => newGame('fareast', n).credits.blue)).toEqual([5, 0, 0]);
  });

  it('offers each game its own player counts', () => {
    const labels = (block: keyof typeof BLOCKS) => BLOCKS[block].playerCounts.map((p) => p.label);
    expect(labels('west')).toEqual(['3', '4', '5', '6', '7–8', '9']);
    expect(labels('east')).toEqual([...labels('west'), '10–11']); // with The Silk Road
    expect(labels('fareast')).toEqual(['6', '7–8', '9–11']); // 3–5 players is one box, North or South
    expect(labels('mega')).toEqual(['10–11', '12', '13–14', '15–18', '19–20']);
    expect(labels('fenorth')).toEqual(['3', '4', '5']);
    expect(labels('fesouth')).toEqual(['3', '4', '5']);
    expect(playerCountLabel('fareast', 7)).toBe('7–8');
    expect(playerCountLabel('fareast', 9)).toBe('9–11');
    expect(playerCountLabel('west', 6)).toBe('6');
    expect(playerCountLabel('west', 13)).toBe('13–14'); // games saved before Mega Empires was its own choice
  });

  it('plays The Far East’s North and South boxes by The Far East’s rules', () => {
    expect(TOP_BLOCKS).toEqual(['west', 'east', 'fareast', 'mega']);
    expect(blockParts('fareast')).toEqual(['fareast', 'fenorth', 'fesouth']);
    expect(blockParts('west')).toEqual(['west']);
    for (const box of ['fenorth', 'fesouth'] as const) {
      expect(rulesFor(box)).toBe(RULES.fe);
      expect(nationsIn(box)).toHaveLength(5);
      for (const n of nationsIn(box)) expect(nationsIn('fareast')).toContain(n);
      // Every Far East game uses all twelve buildings, whoever is playing.
      expect(buildingsIn(box)).toEqual(buildingsIn('fareast'));
      expect(heritageOffer(box, 3)).toBe('always');
      expect(newGame(box, 4).heritage.has).toBe(true);
      expect(heritageOffer(box, 5)).toBeNull();
      expect(sameGame(box, 'fareast')).toBe(true);
    }
    expect(nationsIn('fenorth').map((b) => b.civ)).toEqual(['Heian', 'Ming', 'Mongol', 'Song', 'Tang']);
    expect(nationsIn('fesouth').map((b) => b.civ)).toEqual(['Đại Việt', 'Khmer', 'Majapahit', 'Srivijaya', 'Sulawesi']);
    expect(sameGame('fenorth', 'fesouth')).toBe(false);
    expect(sameGame('west', 'east')).toBe(false);
  });

  it('can start with the Special Buildings expansion on', () => {
    expect(newGame('mega', 12, true).buildings.enabled).toBe(true);
    expect(newGame('fareast', 3).buildings.enabled).toBe(false);
  });
});

describe('costs', () => {
  it('subtracts credits, using the better color for dual-color cards', () => {
    const g = { ...newGame('west', 0), credits: { ...zeroCredits(), blue: 15, green: 25 } };
    expect(cost(g, adv(g, 'Mathematics'))).toBe(adv(g, 'Mathematics').price - 25);
  });

  it('discounts a card when the previous card in its chain is owned', () => {
    let g = newGame('west', 0);
    const base = cost(g, adv(g, 'Democracy'));
    g = { ...g, owned: ['Agriculture'] }; // Agriculture (120) -> Democracy
    expect(cost(g, adv(g, 'Democracy'))).toBe(base - 20);
  });

  it('applies the Library discount to the most expensive other purchase, up to 40', () => {
    const g = consider(newGame('west', 0), 'Library', 'Pottery');
    const { total } = costSummary(g);
    expect(total).toBe(cost(g, adv(g, 'Library')) + cost(g, adv(g, 'Pottery')) - Math.min(40, cost(g, adv(g, 'Pottery'))));
  });

  it('values each commodity as face value x cards squared, doubling treasury with Mining', () => {
    let g = newGame('west', 5);
    g = reducer(g, { type: 'setCommodity', id: 'fish', count: 4 }); // 3 x 16
    g = reducer(g, { type: 'setCommodity', id: 'ochre', count: 2 }); // 1 x 4
    g = reducer(g, { type: 'setCommodity', id: 'gold', count: 1 }); // 9
    g = reducer(g, { type: 'setTreasury', treasury: 10 });
    expect(funds(g)).toBe(48 + 4 + 9 + 10);
    g = { ...g, owned: ['Mining'] };
    expect(funds(g)).toBe(48 + 4 + 9 + 20);
  });
});

describe('buying', () => {
  it('adds face credits and VP, and clears the purchase list and funds', () => {
    let g = newGame('west', 0);
    g = reducer(g, { type: 'setCommodity', id: 'fish', count: 5 }); // 75
    g = buy(g, 'Pottery');
    expect(g.owned).toEqual(['Pottery']);
    expect(g.considering).toEqual([]);
    expect(funds(g)).toBe(0);
    expect(victoryPoints(g)).toBe(1);
    const face = adv(g, 'Pottery').credits;
    expect(g.credits.orange).toBe(face.orange ?? 0);
  });

  it('queues an extra-credit choice before face credits', () => {
    let g = buy(newGame('west', 0), 'Written Record');
    expect(g.queue[0]).toMatchObject({ kind: 'choice', source: 'Written Record', amount: 10 });
    expect(g.credits.green).toBe(0); // face credits wait for the choice
    g = reducer(g, { type: 'resolveChoice', delta: { ...zeroCredits(), blue: 10 } });
    expect(g.queue).toEqual([]);
    expect(g.credits.blue).toBe(10);
    expect(g.credits.green).toBe(5);
    expect(g.creditPicks).toEqual({ 'Written Record': { ...zeroCredits(), blue: 10 } });
  });

  it("keeps what each card's credit choices add up to, specials included", () => {
    let g = { ...newGame('fareast', 6), owned: ['Mechanical Clock', 'Esoteric Doctrine'] };
    for (const color of ['red', 'red'] as const) {
      g = reducer(g, { type: 'activateSpecial', activation: 'gain10', source: 'Mechanical Clock' });
      g = reducer(g, { type: 'resolveChoice', delta: { ...zeroCredits(), [color]: 10 } });
    }
    g = reducer(g, { type: 'activateSpecial', activation: '10for10', source: 'Esoteric Doctrine' });
    g = reducer(g, { type: 'resolveChoice', delta: { ...zeroCredits(), red: -10, blue: 10 } });
    expect(g.creditPicks).toEqual({
      'Mechanical Clock': { ...zeroCredits(), red: 20 },
      'Esoteric Doctrine': { ...zeroCredits(), red: -10, blue: 10 },
    });
    // A special cancelled before its choice adds nothing.
    g = reducer(g, { type: 'activateSpecial', activation: 'gain10', source: 'Mechanical Clock' });
    g = reducer(g, { type: 'cancelChoice' });
    expect(g.creditPicks['Mechanical Clock'].red).toBe(20);
  });

  it('offers a free cheap science after Anatomy, then returns to normal', () => {
    let g = buy(newGame('west', 0), 'Anatomy');
    expect(g.freePick).toBe('cheapScience');
    expect(visibleAdvances(g).advances.every((a) => a.price < 100 && a.colors.includes('green'))).toBe(true);
    g = consider(g, 'Astronavigation');
    expect(costSummary(g).total).toBe(0);
    g = checkout(g);
    expect(g.freePick).toBeNull();
    expect(g.owned).toContain('Astronavigation');
  });

  it('bars The Four Arts without 10 credits in some color', () => {
    const g = consider(newGame('fareast', 0), 'The Four Arts');
    expect(g.considering).toEqual([]);
    const rich = consider(newGame('fareast', 3), 'The Four Arts');
    expect(rich.considering).toEqual(['The Four Arts']);
  });
});

describe('extra credit choices', () => {
  const credits = { ...zeroCredits(), red: 10 };
  it('handles any-mix choices in steps of 5', () => {
    let d = zeroCredits();
    d = choiceTap(10, credits, d, 'blue');
    expect(choiceReady(10, d)).toBe(false);
    d = choiceTap(10, credits, d, 'green');
    expect(choiceReady(10, d)).toBe(true);
    expect(choiceTap(10, credits, d, 'red')).toBe(d);
  });
  it('handles single-color choices', () => {
    const d = choiceTap(-10, credits, zeroCredits(), 'yellow');
    expect(d.yellow).toBe(10);
    expect(choiceReady(-10, d)).toBe(true);
  });
  it('handles 10-for-40 only from a color with 10 credits', () => {
    expect(choiceTap('10for40', credits, zeroCredits(), 'blue')).toEqual(zeroCredits());
    const d = choiceTap('10for40', credits, zeroCredits(), 'red');
    expect(d).toEqual({ blue: 10, green: 10, orange: 10, red: -10, yellow: 10 });
  });
  it('handles 10-for-10 moves and undo', () => {
    let d = choiceTap('10for10', credits, zeroCredits(), 'red');
    expect(choiceReady('10for10', d)).toBe(false);
    expect(choiceTap('10for10', credits, d, 'red')).toEqual(zeroCredits());
    d = choiceTap('10for10', credits, d, 'green');
    expect(choiceReady('10for10', d)).toBe(true);
  });
});

describe('goal', () => {
  const toggle = (s: GameState, ...names: string[]) => names.reduce((g, name) => reducer(g, { type: 'toggleGoal', name }), s);

  it('adds and removes Advances, ignoring names not in the block', () => {
    let g = toggle(newGame('west', 0), 'Pottery', 'Democracy', 'Not An Advance');
    expect(g.goal).toEqual(['Pottery', 'Democracy']);
    g = toggle(g, 'Pottery');
    expect(g.goal).toEqual(['Democracy']);
    expect(reducer(g, { type: 'clearGoal' }).goal).toEqual([]);
  });

  it('keeps bought Advances on the goal and totals what is left', () => {
    let g = toggle(newGame('west', 0), 'Democracy', 'Pottery', 'Agriculture');
    g = buy(g, 'Agriculture');
    const p = goalProgress(g);
    expect(p.bought.map((a) => a.name)).toEqual(['Agriculture']);
    expect(p.toBuy.map((a) => a.name)).toEqual(['Pottery', 'Democracy']); // cheapest first
    expect(p.costLeft).toBe(cost(g, adv(g, 'Pottery')) + cost(g, adv(g, 'Democracy')));
    expect(p.vpLeft).toBe(adv(g, 'Pottery').vp + adv(g, 'Democracy').vp);
  });

  it('lists owned and unowned Advances on the goal', () => {
    let g = toggle(newGame('west', 0), 'Pottery', 'Democracy');
    g = buy(g, 'Pottery');
    g = reducer(g, { type: 'setView', view: { filter: 'goal' } });
    expect(visibleAdvances(g).advances.map((a) => a.name)).toEqual(['Pottery', 'Democracy']);
  });

  it('loads saved games, dropping the Goal tab’s old idea themes', () => {
    const fresh = newGame('west', 0).view;
    expect(loadView({ filter: 'goal', goal: 'trade', ast: 'basic' }, fresh)).toEqual({ ...fresh, filter: 'goal', ast: 'basic' });
    expect(loadView({ strategy: 'treasury', sort: 'cost' }, fresh)).toEqual({ ...fresh, sort: 'cost' });
    expect(loadView(undefined, fresh)).toEqual(fresh);
    expect(loadGoal(undefined, 'west')).toEqual([]);
    expect(loadGoal(['Pottery', 'Pottery', 'Nope', 3], 'west')).toEqual(['Pottery']);
  });
});

describe('guides', () => {
  it('tracks the basic AST', () => {
    let g = reducer(newGame('west', 0), { type: 'setView', view: { ast: 'basic' } });
    expect(astStatus(g)?.next?.abbr).toBe('MBA');
    g = { ...g, owned: ['Pottery', 'Masonry', 'Mysticism'] };
    expect(astStatus(g)?.next?.abbr).toBe('LBA');
  });

  it('estimates cities in the West', () => {
    let g = reducer(newGame('west', 0), { type: 'setBoard', board: { cities: 2, tokens: 20 } });
    // 20 tokens, 4 support existing cities, 16 left, 8 per new city
    expect(potentialCities(g)).toEqual({ lacking: false, build: 2, spare: 0 });
    g = reducer(g, { type: 'setBoard', board: { tokens: 3 } });
    expect(potentialCities(g)).toEqual({ lacking: true });
  });

  it('reduces Far East trade card costs with Literature', () => {
    const g = { ...newGame('fareast', 0), owned: ['Literature'] };
    expect(tradeCardCost(g, 5)).toBe(4);
    expect(tradeCardCost(g, 1)).toBe(1);
  });

  it('personalises the Primal Philosophy special', () => {
    const g = { ...newGame('fareast', 0), owned: ['Primal Philosophy'] };
    expect(specialAbilities(g)[0].text).toContain('number of Advances (1)');
  });
});

describe('token pool', () => {
  const board = (tokens: number, treasury: number) => {
    const g = newGame('west', 5);
    return { ...g, board: { ...g.board, tokens }, funding: { ...g.funding, treasury } };
  };

  it('puts the tokens not on the map or in treasury in stock', () => {
    expect(tokenCount(board(30, 8))).toEqual({ map: 30, treasury: 8, stock: 17, over: 0 });
  });

  it('flags a map and treasury that add up to more than 55', () => {
    expect(tokenCount(board(50, 9))).toEqual({ map: 50, treasury: 9, stock: 0, over: 4 });
  });

  it('works out the map from a count of stock, leaving the treasury out', () => {
    expect(mapFromStock(board(1, 8), 17)).toBe(30);
    expect(mapFromStock(board(1, 50), 17)).toBe(0);
  });

  it('keeps the map when treasury changes, so taxes come out of stock', () => {
    const g = reducer(board(30, 8), { type: 'setTreasury', treasury: 16 });
    expect(tokenCount(g)).toEqual({ map: 30, treasury: 16, stock: 9, over: 0 });
  });
});

describe('trade hand', () => {
  const hand = (g: GameState, counts: Record<string, number>) =>
    Object.entries(counts).reduce((s, [id, count]) => reducer(s, { type: 'setCommodity', id, count }), g);

  it('uses the trade card deck for the block and player count', () => {
    const deck = (block: 'west' | 'east', n: number) => Object.fromEntries(commoditiesFor(block, n).map((c) => [c.name, c.max]));
    expect(Object.keys(deck('west', 5))).toHaveLength(18);
    expect(deck('west', 5)).toMatchObject({ Ochre: 9, Clay: 9, Gold: 5 });
    expect(deck('west', 7).Bone).toBeUndefined(); // 7–8
    expect(deck('east', 3)).toMatchObject({ Flax: 9, Silk: 4 });
    expect(deck('west', 9)).toMatchObject({ Bone: 8, Amber: 4 });
    expect(deck('east', 9)).toMatchObject({ Bone: 8, Flax: 9 });
    expect(deck('east', 10)).toEqual(deck('east', 9)); // The Silk Road's 10–11 for The East
    expect(deck('west', 10)).toEqual(deck('west', 9));
    // 12–14: the West and East split decks only set where cards are drawn; both blocks hold all of them
    expect(deck('west', 12)).toMatchObject({ Ochre: 9, Flax: 9, Clay: 9, Hides: 9, Iron: 8, Gold: 5, Pearls: 5, Silk: 4 });
    expect(deck('east', 12)).toEqual(deck('west', 12));
    expect(deck('west', 13).Bone).toBeUndefined();
    expect(Object.keys(deck('west', 12))).toHaveLength(36);
    // 15–18 adds the extra sets
    expect(deck('east', 15)).toMatchObject({ Iron: 8, Bone: 8, Amber: 4, Pearls: 5 });
    expect(deck('west', 15)).toEqual(deck('east', 15));
    expect(Object.keys(deck('west', 15))).toHaveLength(45);
    expect(commoditiesFor('west', 15).every((c, i, a) => i === 0 || a[i - 1].value <= c.value)).toBe(true);
    // Mega Empires uses the same decks as West/East games of that size
    for (const n of [10, 12, 13, 15]) expect(commoditiesFor('mega', n)).toEqual(commoditiesFor('west', n));
  });

  it('gives the Far East its own commodities, even where names match West/East cards', () => {
    const fe = commoditiesFor('fareast', 5);
    expect(fe).toHaveLength(18);
    expect(fe.find((c) => c.name === 'Fish')).toMatchObject({ id: 'fe-fish', value: 1, max: 9 });
    expect(commoditiesFor('west', 5).find((c) => c.name === 'Fish')?.value).toBe(3);
    expect(fe.map((c) => c.name)).not.toContain('Fruit');
    expect(commoditiesFor('fareast', 7).map((c) => c.name)).not.toContain('Fruit'); // 7–8
    expect(commoditiesFor('fareast', 10).map((c) => c.name)).toContain('Fruit'); // 10–11

    // North on its own uses the same cards; South has its own.
    expect(commoditiesFor('fenorth', 5)).toEqual(fe);
    expect(commoditiesFor('fesouth', 5).map((c) => [c.name, c.value, c.max])).toEqual([
      ['Nuts', 1, 9], ['Roots', 1, 10], ['Reed', 2, 8], ['Clay', 2, 8], ['Leather', 3, 9], ['Mudbrick', 3, 8],
      ['Rice', 4, 7], ['Sugar', 4, 8], ['Yak', 5, 7], ['Poultry', 5, 6], ['Tin', 6, 5], ['Lead', 6, 6],
      ['Cloves', 7, 5], ['Nutmeg', 7, 6], ['Ruby', 8, 5], ['Obsidian', 8, 4], ['Gold', 9, 5], ['Amber', 9, 4],
    ]);
    for (const c of commoditiesFor('fesouth', 3)) expect(commodityById(c.id)).toBe(c);

    let g = newGame('fareast', 5);
    g = reducer(g, { type: 'setCommodity', id: 'fe-jade', count: 2 }); // 8 x 4
    expect(funds(g)).toBe(32);
  });

  it('leaves held commodities out of funds', () => {
    let g = hand(newGame('west', 5), { fish: 3, gold: 2 }); // 27 + 36
    g = reducer(g, { type: 'toggleHeld', id: 'gold' });
    expect(fundsBreakdown(g)).toMatchObject({ cards: 27, held: 36, heldCards: 2, total: 27 });
    g = reducer(g, { type: 'toggleHeld', id: 'gold' });
    expect(funds(g)).toBe(63);
  });

  it('forgets a held commodity once none are left', () => {
    let g = hand(newGame('west', 5), { fish: 3 });
    g = reducer(g, { type: 'toggleHeld', id: 'fish' });
    g = reducer(g, { type: 'setCommodity', id: 'fish', count: 0 });
    expect(g.funding).toEqual({ hand: {}, held: [], treasury: 0 });
    expect(reducer(g, { type: 'toggleHeld', id: 'fish' })).toBe(g);
  });

  it('counts 1 card as a missing card of an incomplete set with Trade Empire', () => {
    let g = hand(newGame('west', 5), { iron: 3, fruit: 1 }); // 18 + 3
    expect(funds(g)).toBe(21);
    g = { ...g, owned: ['Trade Empire'] };
    expect(fundsBreakdown(g)).toMatchObject({ cards: 32, total: 32 }); // 2 x 16
    expect(bestSubstitution(g)).toMatchObject({ substitute: { id: 'fruit' }, set: { id: 'iron' }, gain: 11 });
    // A card of the same face value can stand in too.
    expect(bestSubstitution(hand({ ...newGame('west', 5), owned: ['Trade Empire'] }, { iron: 3, papyri: 1 }))?.gain).toBe(12);
  });

  it('substitutes only a card worth at least the set, into an incomplete set, for a gain', () => {
    const te = (counts: Record<string, number>) => bestSubstitution(hand({ ...newGame('west', 5), owned: ['Trade Empire'] }, counts));
    expect(te({ fish: 3, ochre: 1 })).toBeNull(); // Ochre is worth less than Fish
    expect(te({ marble: 4, gold: 1 })).toBeNull(); // 4 Marble is the whole set
    expect(te({ fruit: 3, wool: 4 })).toBeNull(); // a 5th Fruit adds 21, a Wool from the set costs 28
    expect(te({ iron: 3, gold: 2, fish: 1 })).toMatchObject({ substitute: { id: 'fish' }, set: { id: 'iron' } });
  });

  it('leaves held sets out of substitution', () => {
    let g = hand({ ...newGame('west', 5), owned: ['Trade Empire'] }, { iron: 3, fruit: 1 });
    g = reducer(g, { type: 'toggleHeld', id: 'iron' });
    expect(bestSubstitution(g)).toBeNull();
    expect(fundsBreakdown(g)).toMatchObject({ cards: 3, held: 18 });
  });

  it('needs a higher face value for Silk Routes in the Far East', () => {
    const sr = (counts: Record<string, number>) => bestSubstitution(hand({ ...newGame('fareast', 5), owned: ['Silk Routes'] }, counts));
    expect(sr({ 'fe-bamboo': 3, 'fe-stone': 1 })).toBeNull();
    expect(sr({ 'fe-bamboo': 3, 'fe-terracotta': 1 })).toMatchObject({ advance: 'Silk Routes', gain: 11 });
    expect(bestSubstitution(hand({ ...newGame('fareast', 5), owned: ['Trade Empire'] }, { 'fe-bamboo': 3, 'fe-terracotta': 1 }))).toBeNull();
  });

  it('spends treasury first and leaves the cards, kept or not, in hand', () => {
    let g = hand(newGame('west', 0), { fish: 2, gold: 2 }); // 12 + 36 kept
    g = reducer(g, { type: 'toggleHeld', id: 'gold' });
    g = reducer(g, { type: 'setTreasury', treasury: 100 });
    const price = costSummary(consider(g, 'Pottery')).total;
    g = buy(g, 'Pottery');
    expect(g.funding).toEqual({ hand: { fish: 2, gold: 2 }, held: [], treasury: 100 - price });
  });

  it('turns in only the cards the treasury cannot cover', () => {
    let g = hand(newGame('west', 0), { fish: 2, gold: 3 }); // 12 + 81
    g = reducer(g, { type: 'setTreasury', treasury: 40 });
    g = consider(g, 'Pottery'); // 60
    expect(suggestSpend(g)).toEqual({ cards: { fish: 2, gold: 1 }, treasury: 40 - 1 });
  });

  it('turns in a complete set before treasury, but keeps a set that is one card short', () => {
    const max = commoditiesFor('west', 0).find((c) => c.id === 'gold')!.max;
    const setup = (count: number) =>
      consider(reducer(hand(newGame('west', 0), { gold: count, fish: 1 }), { type: 'setTreasury', treasury: 100 }), 'Pottery'); // 60
    expect(suggestSpend(setup(max))).toEqual({ cards: { gold: max }, treasury: 0 });
    expect(suggestSpend(setup(max - 1))).toEqual({ cards: {}, treasury: 60 });
  });

  it('turns in enough cards to get down to the hand limit', () => {
    let g = hand(newGame('west', 0), { ochre: 6, fish: 4 });
    g = consider(reducer(g, { type: 'setTreasury', treasury: 60 }), 'Pottery'); // 60
    const spend = suggestSpend(g);
    // Two Ochre (the cheapest to lose) bring 10 cards down to 8; they count 36 - 16 = 4.
    expect(spend).toEqual({ cards: { ochre: 2 }, treasury: 56 });
    expect(reviewSpend(g, spend)).toMatchObject({ left: 8, limit: 8, ok: true });
  });

  it('raises the hand limit with Roadbuilding, including one being bought', () => {
    expect(handLimit(newGame('west', 0))).toBe(8);
    expect(handLimit(consider(newGame('west', 0), 'Roadbuilding'))).toBe(9);
    // One more card with 12 or more players.
    expect([10, 12, 13, 15].map((n) => handLimit(newGame('mega', n)))).toEqual([8, 9, 9, 9]);
    expect(handLimit({ ...newGame('fareast', 5), owned: ['Horsemanship'] })).toBe(7);
    expect(handLimit({ ...newGame('fareast', 5), owned: ['Paper Money', 'Postal System'] })).toBe(10);
  });

  it('does not buy without the funds, or with a payment that leaves too many cards', () => {
    const poor = consider(hand(newGame('west', 0), { fish: 2 }), 'Pottery');
    expect(reducer(poor, { type: 'buy' })).toBe(poor);
    const kept = reducer(consider(reducer(hand(newGame('west', 0), { ochre: 9 }), { type: 'toggleHeld', id: 'ochre' }), 'Pottery'), { type: 'setTreasury', treasury: 60 });
    expect(reducer(kept, { type: 'buy' })).toBe(kept);
    const adjusted = reducer(kept, { type: 'buy', spend: { cards: { ochre: 1 }, treasury: 59 } });
    expect(adjusted.funding).toEqual({ hand: { ochre: 8 }, held: [], treasury: 1 });
    expect(reducer(kept, { type: 'buy', spend: { cards: { ochre: 1 }, treasury: 61 } })).toBe(kept);
  });

  it('buys without the funds when forced, turning nothing in', () => {
    const poor = consider(hand(newGame('west', 0), { fish: 2 }), 'Pottery');
    const bought = reducer(poor, { type: 'buy', force: true });
    expect(bought.owned).toContain('Pottery');
    expect(bought.funding).toEqual(poor.funding);
  });

  it('suggests a payment quickly from a large, varied hand', () => {
    const ids = commoditiesFor('west', 15).slice(0, 18).map((c) => [c.id, 1] as const);
    const g = consider(reducer(hand(newGame('west', 15), Object.fromEntries(ids)), { type: 'setTreasury', treasury: 5 }), 'Pottery');
    const start = performance.now();
    suggestSpend(g);
    expect(performance.now() - start).toBeLessThan(1000);
  });

  it('spends doubled treasury at half the tokens, rounding up', () => {
    let g = { ...newGame('west', 0), owned: ['Mining'] };
    g = reducer(g, { type: 'setTreasury', treasury: 40 });
    const price = costSummary(consider(g, 'Pottery')).total;
    g = buy(g, 'Pottery');
    expect(g.funding.treasury).toBe(40 - Math.ceil(price / 2));
  });

  it('keeps only the treasury from games saved before the hand existed', () => {
    expect(loadFunding({ sets: [{ rank: 3, qty: 2 }], misc: 4, treasury: 12 })).toEqual({ hand: {}, held: [], treasury: 12 });
    expect(loadFunding(undefined)).toEqual({ hand: {}, held: [], treasury: 0 });
    expect(loadFunding({ hand: { fish: 2 }, held: ['fish', 'gold'], treasury: 3 })).toEqual({ hand: { fish: 2 }, held: ['fish'], treasury: 3 });
  });
});

describe('special buildings', () => {
  const withBuildings = (block: 'west' | 'fareast' = 'west', players = 5) =>
    reducer(newGame(block, players), { type: 'setBuildings', buildings: { enabled: true } });
  const control = (g: GameState, ...ids: string[]) => ids.reduce((s, id) => reducer(s, { type: 'toggleControl', id }), g);
  const hand = (g: GameState, counts: Record<string, number>) =>
    Object.entries(counts).reduce((s, [id, count]) => reducer(s, { type: 'setCommodity', id, count }), g);

  it('is off in new games and offers each game only its own nations’ buildings', () => {
    expect(newGame('west', 5).buildings.enabled).toBe(false);
    expect(buildingsIn('west')).toHaveLength(9);
    expect(buildingsIn('east')).toHaveLength(9);
    expect(buildingsIn('mega')).toHaveLength(18);
    expect(buildingsIn('mega')).toEqual(expect.arrayContaining([...buildingsIn('west'), ...buildingsIn('east')]));
    expect(buildingsIn('fareast').map((b) => b.civ)).toContain('Heian');
    expect(buildingsIn('fareast')).toHaveLength(12);
    expect(nationsIn('fareast')).toHaveLength(11);
    expect(nationsIn('fareast').map((b) => b.id)).toContain('tibet');
    expect(nationsIn('fareast').map((b) => b.id)).not.toContain('zhangzhung'); // only a building there
    for (const b of ['west', 'east', 'mega'] as const) expect(nationsIn(b)).toEqual(buildingsIn(b));
    expect(buildingsIn('fareast').find((b) => b.id === 'ming')?.name).toBe('Forbidden City of Beijing');
    const fe = withBuildings('fareast');
    expect(reducer(fe, { type: 'toggleSpecialBuilding' }).buildings.considering).toBe(true);
    expect(buildingPoints(fe)).not.toBeNull();
    expect(reducer(newGame('west', 5), { type: 'setBuildings', buildings: { civ: 'tang' } }).buildings.civ).toBeNull();
  });

  it('gives every nation a token color and finds nations as players type them', () => {
    for (const b of SPECIAL_BUILDINGS) expect(b.color).toMatch(/^#[0-9a-f]{6}$/);
    expect(nationByName('rome')?.color).toBe('#eb0585');
    expect(nationByName(' Dai  Viet ')?.id).toBe('daiviet');
    expect(nationByName('The Celt')?.id).toBe('celt');
    expect(nationByName('Atlantis')).toBeUndefined();
    expect(contrastRatio('#000000', '#ffffff')).toBeCloseTo(21);
    expect(contrastRatio('#ffffff', '#ffffff')).toBe(1);
  });

  it('numbers each nation by its place on the A.S.T.', () => {
    expect(nationsByAst(buildingsIn('mega')).map((b) => b.ast)).toEqual(Array.from({ length: 18 }, (_, i) => i + 1));
    expect(nationsByAst(buildingsIn('west')).map((b) => b.ast)).toEqual([1, 3, 5, 7, 9, 11, 13, 15, 17]);
    expect(nationsByAst(buildingsIn('east')).map((b) => b.ast)).toEqual([2, 4, 6, 8, 10, 12, 14, 16, 18]);
    expect(nationsByAst(buildingsIn('west'))[0].civ).toBe('Minoa');
    expect(nationsByAst(nationsIn('fareast')).map((b) => b.ast)).toEqual([1, 3, 5, 7, 9, 11, 13, 15, 17, 19, 21]);
  });

  it('costs 30, 40 or 50 by A.S.T. era and is bought with the Advances', () => {
    let g = reducer(withBuildings(), { type: 'toggleSpecialBuilding' });
    expect(g.buildings.era).toBe('eba');
    expect(costSummary(g).total).toBe(30);
    g = reducer(g, { type: 'setBuildings', buildings: { era: 'mba' } });
    expect(costSummary(g).total).toBe(30);
    g = reducer(g, { type: 'setBuildings', buildings: { era: 'lia' } });
    g = consider(g, 'Pottery');
    expect(costSummary(g).total).toBe(50 + cost(g, adv(g, 'Pottery')));
    g = checkout(g);
    expect(g.owned).toEqual(['Pottery']);
    // Which building it is gets chosen after the purchase.
    expect(g.queue[0]).toEqual({ kind: 'building' });
    expect(g.buildings).toMatchObject({ owned: null, considering: false });
    g = reducer(g, { type: 'chooseBuilding', id: 'hellas' });
    expect(g.buildings).toMatchObject({ owned: 'hellas', controlled: ['hellas'] });
    expect(g.queue.every((q) => q.kind === 'face') || g.queue.length === 0).toBe(true);
  });

  it('offers the Special Building in the Advances list, worth 5 when sorting', () => {
    const find = (g: GameState) => visibleAdvances(g).items.findIndex((i) => i.kind === 'building');
    expect(find(newGame('west', 5))).toBe(-1);
    const g = withBuildings();
    expect(find(g)).toBeGreaterThan(-1);
    expect(find(reducer(g, { type: 'setView', view: { sort: 'vp' } }))).toBeLessThan(
      visibleAdvances(reducer(g, { type: 'setView', view: { sort: 'vp' } })).items.findIndex((i) => i.kind === 'advance' && i.advance.vp < 5),
    );
    expect(find(reducer(g, { type: 'setOwnedBuilding', id: 'rome' }))).toBe(-1);
  });

  it('lists controlled buildings with Owned items, worth what they are to you but outside the Advances VP', () => {
    let g = reducer(withBuildings(), { type: 'setBuildings', buildings: { civ: 'rome' } });
    g = reducer(g, { type: 'setOwnedBuilding', id: 'hellas' });
    g = control(g, 'rome', 'egypt');
    g = reducer(g, { type: 'setView', view: { filter: 'owned' } });
    const items = visibleAdvances(g).items.flatMap((i) => (i.kind === 'controlled' ? [[i.id, i.vp, i.owned]] : []));
    expect(items).toEqual(expect.arrayContaining([['hellas', 3, true], ['rome', 3, false], ['egypt', 1, false]]));
    expect(items).toHaveLength(3);
    expect(victoryPoints(g)).toBe(0);
  });

  it('returns to the list, and to the goal, when the building you own is sacrificed', () => {
    const listed = (g: GameState) => visibleAdvances(g).items.some((i) => i.kind === 'building');
    let g = reducer(withBuildings(), { type: 'toggleBuildingGoal' });
    g = reducer(g, { type: 'toggleSpecialBuilding' });
    g = reducer(checkout(g), { type: 'chooseBuilding', id: 'rome' });
    expect(listed(reducer(g, { type: 'setView', view: { filter: 'goal' } }))).toBe(false);
    const gone = reducer(g, { type: 'sacrificeBuilding', id: 'rome' });
    expect(listed(reducer(gone, { type: 'setView', view: { filter: 'unowned' } }))).toBe(true);
    expect(listed(reducer(gone, { type: 'setView', view: { filter: 'goal' } }))).toBe(true);
  });

  it('can be discounted by Library, as if it were an Advance', () => {
    let g = reducer(withBuildings(), { type: 'toggleSpecialBuilding' });
    g = consider(g, 'Library');
    expect(costSummary(g)).toMatchObject({ libraryDiscount: 30, total: cost(g, adv(g, 'Library')) });
    g = reducer(g, { type: 'setBuildings', buildings: { era: 'eia' } });
    expect(costSummary(g)).toMatchObject({ libraryDiscount: 40, total: cost(g, adv(g, 'Library')) + 10 });
  });

  it('can be bought without any Advances, paying from the treasury', () => {
    let g = reducer(withBuildings(), { type: 'setBuildings', buildings: { era: 'lba' } });
    g = reducer(reducer(g, { type: 'toggleSpecialBuilding' }), { type: 'setTreasury', treasury: 50 });
    g = checkout(g);
    g = reducer(g, { type: 'chooseBuilding', id: 'rome' });
    expect(g.buildings.owned).toBe('rome');
    expect(g.funding.treasury).toBe(10);
  });

  it('allows only one owned building, from those not already on the board', () => {
    let g = reducer(withBuildings(), { type: 'setOwnedBuilding', id: 'minoa' });
    expect(reducer(g, { type: 'toggleSpecialBuilding' }).buildings.considering).toBe(false);
    expect(reducer(newGame('west', 5), { type: 'toggleSpecialBuilding' }).buildings.considering).toBe(false);
    g = reducer(withBuildings(), { type: 'toggleSpecialBuilding' });
    g = checkout(g);
    g = control(g, 'hatti');
    expect(reducer(g, { type: 'chooseBuilding', id: 'hatti' }).buildings.owned).toBeNull();
  });

  it('scores the rulesheet example', () => {
    // Joel (Hellas) owns and controls the Parthenon.
    let joel = reducer(withBuildings(), { type: 'setBuildings', buildings: { civ: 'hellas' } });
    joel = reducer(joel, { type: 'setOwnedBuilding', id: 'hellas' });
    expect(buildingPoints(joel)).toEqual({ owned: 2, controlled: 1, historic: 2, total: 5 });
    // Rob (Hatti) owns the Hattusan City Walls but lost control of them.
    let rob = reducer(withBuildings(), { type: 'setBuildings', buildings: { civ: 'hatti' } });
    rob = control(reducer(rob, { type: 'setOwnedBuilding', id: 'hatti' }), 'hatti');
    expect(buildingPoints(rob)?.total).toBe(2);
    // Linda (Minoa) owns the Great Palace without controlling it, and controls the Hattusan City Walls.
    let linda = reducer(withBuildings(), { type: 'setBuildings', buildings: { civ: 'minoa' } });
    linda = control(reducer(linda, { type: 'setOwnedBuilding', id: 'minoa' }), 'minoa', 'hatti');
    expect(buildingPoints(linda)?.total).toBe(3);
    // Building VP stay apart from Advance VP.
    expect(victoryPoints(buy(linda, 'Pottery'))).toBe(1);
  });

  it('counts sacrificed buildings as missing cards of incomplete sets', () => {
    let g = control(withBuildings(), 'hellas', 'rome');
    g = hand(g, { resin: 4 }); // 112
    g = reducer(g, { type: 'toggleSacrifice', id: 'hellas' });
    expect(fundsBreakdown(g)).toMatchObject({ cards: 175, buildingCards: { sacrificed: 1, used: 1, gain: 63 } });
    g = reducer(hand(g, { resin: 3 }), { type: 'toggleSacrifice', id: 'rome' });
    expect(fundsBreakdown(g).cards).toBe(175); // 3 Resin + 2 buildings, as on the rulesheet
    // A complete set has no room: 5 Resin is every card in the deck.
    g = hand(g, { resin: 5 });
    expect(fundsBreakdown(g)).toMatchObject({ cards: 175, buildingCards: { used: 0, gain: 0 } });
  });

  it('puts building cards where they add the most, alongside Trade Empire', () => {
    let g = control({ ...withBuildings(), owned: ['Trade Empire'] }, 'hellas', 'rome');
    g = hand(g, { iron: 3, fruit: 1, gold: 1 }); // 18 + 3 + 9
    g = reducer(reducer(g, { type: 'toggleSacrifice', id: 'hellas' }), { type: 'toggleSacrifice', id: 'rome' });
    // Best: both buildings to Gold (9 x 9 = 81, +72) and Fruit standing in for Iron (+11).
    const f = fundsBreakdown(g);
    expect(f.buildingCards?.sets).toEqual([{ set: expect.objectContaining({ id: 'gold' }), cards: 2 }]);
    expect(f.substitution).toMatchObject({ substitute: { id: 'fruit' }, set: { id: 'iron' } });
    expect(f.cards).toBe(30 + 72 + 11);
  });

  it('removes sacrificed buildings when buying, and ownership with them', () => {
    let g = reducer(withBuildings(), { type: 'setOwnedBuilding', id: 'hellas' });
    g = control(g, 'rome');
    g = hand(g, { resin: 2 }); // 28, or 63 with a building as a third Resin
    g = reducer(g, { type: 'toggleSacrifice', id: 'hellas' });
    g = buy(g, 'Pottery');
    expect(g.buildings).toMatchObject({ owned: null, controlled: ['rome'], sacrificing: [] });
  });

  it('keeps a marked building when the purchase does not need it', () => {
    let g = reducer(withBuildings(), { type: 'setOwnedBuilding', id: 'hellas' });
    g = reducer(hand(g, { resin: 4 }), { type: 'toggleSacrifice', id: 'hellas' });
    g = buy(g, 'Pottery');
    expect(g.buildings).toMatchObject({ owned: 'hellas', controlled: ['hellas'], sacrificing: [] });
  });

  it('sacrifices an owned building to soften a calamity', () => {
    let g = reducer(withBuildings(), { type: 'setOwnedBuilding', id: 'hellas' });
    g = reducer(g, { type: 'sacrificeBuilding', id: 'hellas' });
    expect(g.buildings).toMatchObject({ owned: null, controlled: [] });
  });

  it('stops planning a sacrifice once control is lost, and drops plans when switched off', () => {
    let g = control(withBuildings(), 'rome');
    g = reducer(g, { type: 'toggleSacrifice', id: 'rome' });
    expect(control(g, 'rome').buildings.sacrificing).toEqual([]);
    g = reducer(g, { type: 'toggleSpecialBuilding' });
    g = reducer(g, { type: 'setBuildings', buildings: { enabled: false } });
    expect(g.buildings).toMatchObject({ considering: false, sacrificing: [], controlled: ['rome'] });
    expect(costSummary(g).total).toBe(0);
  });

  it('loads saved buildings, starting older games with the expansion off', () => {
    expect(loadBuildings(undefined, 'west')).toEqual(newGame('west', 5).buildings);
    expect(loadBuildings({ enabled: true, owned: 'rome', controlled: ['rome', 'tang'] }, 'fareast')).toMatchObject({ owned: null, controlled: ['tang'] });
    expect(
      loadBuildings({ enabled: true, civ: 'atlantis', era: 'iron', owned: 'rome', controlled: ['rome', 'rome', 'nowhere'], considering: true, sacrificing: ['rome', 'hellas'] }, 'west'),
    ).toEqual({ enabled: true, civ: null, era: 'eia', owned: 'rome', controlled: ['rome'], considering: false, goal: false, sacrificing: ['rome'] });
  });
});

describe('cultural heritage', () => {
  const hand = (g: GameState, counts: Record<string, number>) =>
    Object.entries(counts).reduce((s, [id, count]) => reducer(s, { type: 'setCommodity', id, count }), g);
  const use = (g: GameState) => reducer(g, { type: 'toggleHeritage' });

  it('is held from the start by the Far East at 3 and 4 players only', () => {
    expect(newGame('fareast', 3).heritage).toEqual({ enabled: true, has: true, use: false });
    expect(newGame('fareast', 4).heritage.has).toBe(true);
    expect(newGame('fareast', 5).heritage.has).toBe(false);
    expect(newGame('west', 3).heritage.has).toBe(false);
    expect(newGame('fareast', 3, false, false).heritage.has).toBe(true);
    expect(reducer(newGame('fareast', 5), { type: 'toggleHeritage' }).heritage.use).toBe(false);
  });

  it('is an option in The West and The East at 3 and 4 players only', () => {
    expect(heritageOffer('west', 4)).toBe('optional');
    expect(heritageOffer('east', 3)).toBe('optional');
    expect(heritageOffer('west', 5)).toBeNull();
    expect(heritageOffer('mega', 3)).toBeNull();
    expect(newGame('west', 3, false, true).heritage).toEqual({ enabled: true, has: true, use: false });
    expect(newGame('east', 4, false, true).heritage.has).toBe(true);
    expect(newGame('east', 5, false, true).heritage.has).toBe(false);
  });

  it('can be switched on and off from the menu in West and East games at 3 and 4 players', () => {
    let g = newGame('east', 3);
    expect(g.heritage.enabled).toBe(false);
    g = reducer(g, { type: 'setHeritageModule', enabled: true });
    expect(g.heritage).toEqual({ enabled: true, has: true, use: false });
    g = reducer(hand(use(g), { 'fe-silver': 1 }), { type: 'setHeritageModule', enabled: false });
    expect(g.heritage).toEqual({ enabled: false, has: false, use: false });
    // Not offered at 5 players, nor in The Far East, which always has it.
    expect(reducer(newGame('west', 5), { type: 'setHeritageModule', enabled: true }).heritage.has).toBe(false);
    expect(reducer(newGame('fareast', 3), { type: 'setHeritageModule', enabled: false }).heritage.has).toBe(true);
  });

  it('counts as one missing card of an incomplete set', () => {
    let g = hand(newGame('fareast', 3), { 'fe-silver': 3 }); // 6 x 3 x 3
    expect(funds(g)).toBe(54);
    g = use(g);
    expect(fundsBreakdown(g)).toMatchObject({ cards: 96, buildingCards: { heritage: true, used: 1, gain: 42 } });
  });

  it('adds nothing to a complete set or without a card of that set', () => {
    const full = use(hand(newGame('fareast', 4), { 'fe-silver': 5 }));
    expect(funds(full)).toBe(150);
    expect(fundsBreakdown(full).buildingCards).toMatchObject({ used: 0, gain: 0 });
    expect(funds(use(newGame('fareast', 4)))).toBe(0);
  });

  it('is discarded on buying only when it added something', () => {
    const wasted = buy(use(newGame('fareast', 3)), 'Administrative System');
    expect(wasted.heritage).toEqual({ enabled: true, has: true, use: true });
    const spent = buy(use(hand(newGame('fareast', 3), { 'fe-silver': 3 })), 'Administrative System');
    expect(spent.heritage).toEqual({ enabled: true, has: false, use: false });
    expect(reducer(spent, { type: 'toggleHeritage' }).heritage.use).toBe(false);
  });

  it('works alongside a sacrificed building, which takes the first place', () => {
    let g = reducer(newGame('fareast', 3), { type: 'setBuildings', buildings: { enabled: true } });
    g = reducer(reducer(g, { type: 'toggleControl', id: 'tang' }), { type: 'toggleSacrifice', id: 'tang' });
    g = use(hand(g, { 'fe-silver': 3 }));
    expect(fundsBreakdown(g).buildingCards).toMatchObject({ sacrificed: 1, heritage: true, used: 2 });
    const bought = buy(g, 'Administrative System');
    expect(bought.heritage.has).toBe(false);
  });

  it('is loaded from a saved game, which before it counts as already used', () => {
    expect(loadHeritage(undefined)).toEqual({ enabled: false, has: false, use: false });
    expect(loadHeritage({ enabled: true, has: true, use: true })).toEqual({ enabled: true, has: true, use: true });
    expect(loadHeritage({ enabled: true, has: false })).toEqual({ enabled: true, has: false, use: false });
    expect(loadHeritage({ has: false, use: true })).toEqual({ enabled: false, has: false, use: false });
  });
});

describe('calamities', () => {
  it('flags calamities that owned Advances make worse on balance', () => {
    const g = newGame('west', 5);
    expect(worsenedCalamities(g).has('Famine')).toBe(false);
    const withAgriculture = { ...g, owned: ['Agriculture'] };
    expect(worsenedCalamities(withAgriculture).has('Famine')).toBe(true);
    expect(worsenedCalamities({ ...g, owned: ['Agriculture', 'Pottery'] }).has('Famine')).toBe(false);
    expect(worsenedCalamities({ ...g, owned: ['Calendar'] }).has('Famine')).toBe(false);
  });
});

describe('choosing a nation during the game', () => {
  it('only names it when it buys the same cards', () => {
    const g = { ...newGame('silk', 12), owned: ['Mysticism'], goal: ['Pottery'] };
    expect(losesAdvances(g, 'maurya')).toBe(false);
    expect(reducer(g, { type: 'setNation', civ: 'maurya' })).toEqual({ ...g, buildings: { ...g.buildings, civ: 'maurya' } });
    const west = newGame('west', 5);
    expect(reducer(west, { type: 'setNation', civ: 'ming' })).toBe(west);
  });

  it('switches the cards for a nation of the other side, and keeps the board', () => {
    let g = newGame('silk', 12, true);
    g = reducer(g, { type: 'setBoard', board: { cities: 2, tokens: 9 } });
    g = reducer(g, { type: 'setTreasury', treasury: 4 });
    g = { ...g, owned: ['Mysticism'], credits: { ...g.credits, blue: 25 }, creditPicks: { Mysticism: g.credits }, considering: ['Pottery'], goal: ['Pottery'], calamities: ['Famine'] };
    expect(losesAdvances(g, 'ming')).toBe(true);
    const fe = reducer(g, { type: 'setNation', civ: 'ming' });
    expect(fe).toMatchObject({ block: 'silkfe', turn: 1, owned: [], considering: [], goal: [], creditPicks: {}, board: g.board, buildings: { civ: 'ming', enabled: true } });
    expect(fe.funding).toEqual(g.funding);
    expect(fe.credits).toEqual(newGame('silkfe', 12).credits);
    expect(losesAdvances(fe, 'maurya')).toBe(false);
    expect(reducer(fe, { type: 'setNation', civ: 'maurya' }).block).toBe('silk');
  });
});
