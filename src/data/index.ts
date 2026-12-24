import { seatBlock, type Block as TradeBlock } from '@torontomegaempires/megagames-client';
import { advancesFarEast } from './advances-fe';
import { advancesWestEast } from './advances-we';
import { calamitiesFarEast } from './calamities-fe';
import { calamitiesWestEast } from './calamities-we';
import { interactions } from './interactions';
import type { AdvanceDef, CalamityDef, Color, InteractionDef } from './types';
import { COLORS } from './types';
import type { SpecialBuilding } from './buildings';
import { buildingById, buildingsFor, nationByName, SPECIAL_BUILDINGS } from './buildings';

export * from './types';
export * from './commodities';
export * from './buildings';

/**
 * The game being played. Mega Empires is The West and The East together, for 10 or more players.
 * The Far East comes in a North and a South box, each a game on its own or the two together.
 *
 * With The Silk Road, Mega Empires also takes in The Far East: The East with it (`silk`) or all
 * three (`silk3`). There the players of one game hold different Advances, so each has a second id,
 * ending in `fe`, for the phones of players with The Far East's. The first id stands for the table.
 */
export type BlockId = 'west' | 'east' | 'fareast' | 'fenorth' | 'fesouth' | 'mega' | 'silk' | 'silkfe' | 'silk3' | 'silk3fe';
export type RuleSet = 'we' | 'fe';

/**
 * A player count choice: the value is the lowest count in the range, and is what a game saves.
 * A range shares its trade cards, starting credits, limits, nations and Advances. In Mega Empires
 * a few nations still change trade blocks within one, so a shared game has the exact count, and any
 * count in the range may be saved.
 */
export interface PlayerCount {
  value: number;
  /** The highest count in the range. */
  max: number;
  label: string;
}

export interface Block {
  name: string;
  /** The letters on the game's colored mark. */
  mark: string;
  rules: RuleSet;
  playerCounts: readonly PlayerCount[];
  /** A box of a bigger game: chosen on the start screen under that game, by its `part` name. */
  partOf?: BlockId;
  part?: string;
  /** The boxes a Mega Empires game combines, by Mega Games' name for them. */
  combination?: 'west-east' | 'east-far-east' | 'west-east-far-east';
  /** In a Mega Empires game with The Far East: the ids for players with each set of Advances. */
  sides?: { we: BlockId; fe: BlockId };
  /** The nations (by building id) a box comes with, when it has only some of its game's. */
  nations?: string[];
}

const pc = (value: number, max = value): PlayerCount => ({ value, max, label: max > value ? `${value}–${max}` : String(value) });
/** The ranges both of the combinations 12 to 20 players can choose share. */
const TWO_BLOCKS = [pc(12), pc(13, 14), pc(15, 18), pc(19, 20)];

const SILK = { name: 'Mega Empires – East + Far East', mark: 'ME', playerCounts: TWO_BLOCKS, partOf: 'mega', part: 'East + Far East', combination: 'east-far-east', sides: { we: 'silk', fe: 'silkfe' } } as const;
const SILK_3 = { name: 'Mega Empires – all three', mark: 'ME', playerCounts: [pc(21, 29), pc(30)], partOf: 'mega', part: 'All three', combination: 'west-east-far-east', sides: { we: 'silk3', fe: 'silk3fe' } } as const;

export const BLOCKS: Record<BlockId, Block> = {
  west: { name: 'The West', mark: 'W', rules: 'we', playerCounts: [pc(3), pc(4), pc(5), pc(6), pc(7, 8), pc(9)] },
  east: { name: 'The East', mark: 'E', rules: 'we', playerCounts: [pc(3), pc(4), pc(5), pc(6), pc(7, 8), pc(9), pc(10, 11)] },
  // The Far East adds its extra commodity sets at 9–11 players and a census board for 6–11.
  // 6 players start with 5 credits and 7 or more with none (its 6–11 player rulebook). Games saved
  // when 6–8 was one choice are 6, and keep the credits they started with.
  // With 3–5 players it is one box, North or South, so both boxes together start at 6.
  fareast: { name: 'The Far East', mark: 'FE', rules: 'fe', playerCounts: [pc(6), pc(7, 8), pc(9, 11)], part: 'Both' },
  fenorth: { name: 'The Far East – North', mark: 'FE', rules: 'fe', playerCounts: [pc(3), pc(4), pc(5)], partOf: 'fareast', part: 'North', nations: ['mongol', 'heian', 'ming', 'tang', 'song'] },
  fesouth: { name: 'The Far East – South', mark: 'FE', rules: 'fe', playerCounts: [pc(3), pc(4), pc(5)], partOf: 'fareast', part: 'South', nations: ['majapahit', 'daiviet', 'srivijaya', 'khmer', 'sulawesi'] },
  mega: { name: 'Mega Empires', mark: 'ME', rules: 'we', playerCounts: [pc(10, 11), ...TWO_BLOCKS], part: 'West + East', combination: 'west-east' },
  silk: { ...SILK, rules: 'we' },
  silkfe: { ...SILK, rules: 'fe' },
  silk3: { ...SILK_3, rules: 'we' },
  silk3fe: { ...SILK_3, rules: 'fe' },
};

export interface Advance extends AdvanceDef {
  description: string;
  colors: Color[];
  vp: 1 | 3 | 6;
  /** Strategic chain number: each cheap card and the two cards it leads to. */
  chain: number;
  prev?: string;
  next?: string;
  calamities: InteractionDef[];
}

export interface Calamity extends CalamityDef {
  advances: InteractionDef[];
  /** From another block's cards, traded across in a game that combines them. */
  otherBlock?: boolean;
}

export interface TradePower {
  stack: number | string;
  tokens: number;
  text: string | null;
  /** Advance granting the power, or null for powers everyone has. */
  advance: string | null;
  /** Shown instead of an advance name for powers everyone has. */
  label?: string;
  onlyFewPlayers?: boolean;
}

export interface RuleData {
  rules: RuleSet;
  /** The rules of a game that combines The Far East with another block. */
  combined?: boolean;
  advances: Advance[];
  byName: Map<string, Advance>;
  calamities: Calamity[];
  tradePowers: TradePower[];
  /** Advance that doubles treasury value when buying advances. */
  treasuryDoubler: string;
  /**
   * Advance that lets one commodity card stand in for a missing card of an incomplete set
   * when buying: Trade Empire in West/East (a card of at least the same face value) and
   * Silk Routes in the Far East (a card of higher face value).
   */
  setSubstitute: { advance: string; higherOnly: boolean };
}

export function vpForPrice(price: number): 1 | 3 | 6 {
  return price >= 200 ? 6 : price >= 100 ? 3 : 1;
}

/** Corrections to the generated calamity texts, by calamity name. */
const CALAMITY_TEXT: Record<RuleSet, Record<string, Partial<Pick<CalamityDef, 'description' | 'descriptionFewPlayers'>>>> = {
  we: {},
  fe: {
    // With 5 or more players there are two secondary victims, not one as with 3-4.
    'Pirate Invasion': {
      description:
        'The beneficiary selects 2 of your coastal cities to replace with pirate cities. If you have cities in areas with a pirate ship, 1 additional city is replaced. You select 1 city from each of two secondary victims, not the beneficiary, and replace them with pirate cities. All selected cities must be from areas with a river or pirate ship if possible, otherwise any coastal areas.',
    },
  },
};

/** Main rules text; trade, special and bonus effects are shown separately. */
function defaultDescription(a: AdvanceDef): string {
  return a.description ?? a.shortDescription ?? '';
}

function build(rules: RuleSet, defs: AdvanceDef[], calDefs: CalamityDef[]): RuleData {
  const advances: Advance[] = defs.map((d) => ({
    ...d,
    description: defaultDescription(d),
    colors: d.color.split('_').filter((c): c is Color => (COLORS as readonly string[]).includes(c)),
    vp: vpForPrice(d.price),
    chain: 0,
    calamities: [],
  }));
  const byName = new Map(advances.map((a) => [a.name, a]));

  for (const a of advances) {
    if (!a.nextname) continue;
    const next = byName.get(a.nextname);
    if (!next) throw new Error(`Unknown next advance ${a.nextname}`);
    a.next = next.name;
    next.prev = a.name;
  }

  // Chains start at each card priced under 100 and run through its next two cards.
  let chain = 1;
  for (const a of advances) {
    if (a.price >= 100) continue;
    a.chain = chain++;
    let n = a.next ? byName.get(a.next) : undefined;
    for (let i = 0; i < 2 && n; i++) {
      n.chain = a.chain;
      n = n.next ? byName.get(n.next) : undefined;
    }
  }

  const calamities: Calamity[] = calDefs.map((c) => ({ ...c, ...CALAMITY_TEXT[rules][c.name], advances: [] }));
  const calByName = new Map(calamities.map((c) => [c.name, c]));
  for (const i of interactions.filter((x) => x.block === rules)) {
    const a = byName.get(i.advance);
    const c = calByName.get(i.calamity);
    if (!a || !c) throw new Error(`Bad interaction ${i.advance} / ${i.calamity}`);
    a.calamities.push(i);
    c.advances.push(i);
  }

  const tradePowers: TradePower[] = [{ stack: 9, tokens: 15, text: null, advance: null, label: 'everyone' }];
  if (rules === 'fe') {
    tradePowers.push({ stack: '0 (water)', tokens: 2, text: null, advance: null, label: '3–4 players', onlyFewPlayers: true });
  }
  for (const a of advances) {
    if (!a.trade) continue;
    if (typeof a.trade === 'string') {
      tradePowers.push({ stack: 10, tokens: -1, text: a.trade, advance: a.name });
    } else {
      for (const t of a.trade) tradePowers.push({ stack: t.stack, tokens: t.tokens, text: t.extra ?? null, advance: a.name });
    }
  }
  // Numbered stacks in order; text stacks starting with "0" go first, other text stacks last.
  const rank = (t: TradePower) => (typeof t.stack === 'number' ? t.stack : t.stack.startsWith('0') ? -1 : 99);
  tradePowers.sort((t1, t2) => rank(t1) - rank(t2));

  return {
    rules,
    advances,
    byName,
    calamities,
    tradePowers,
    treasuryDoubler: rules === 'we' ? 'Mining' : 'Treasure Voyages',
    setSubstitute: rules === 'we' ? { advance: 'Trade Empire', higherOnly: false } : { advance: 'Silk Routes', higherOnly: true },
  };
}

export const RULES: Record<RuleSet, RuleData> = {
  we: build('we', advancesWestEast, calamitiesWestEast),
  fe: build('fe', advancesFarEast, calamitiesFarEast),
};

/**
 * The rules for players of a game with The Far East and another block. Each block draws its own
 * calamities, but the tradeable and minor ones can be traded to anyone. Their effects are the ones in
 * that block's own rulebook, and no Advance of another block names them, so none change them.
 */
function combined(rules: RuleSet): RuleData {
  const own = RULES[rules];
  const names = new Set(own.calamities.map((c) => c.name));
  const others = RULES[rules === 'we' ? 'fe' : 'we'].calamities
    .filter((c) => c.category !== 'nontradeable' && !names.has(c.name))
    .map((c) => ({ ...c, advances: [], otherBlock: true }));
  const minorFirst = (c: Calamity) => (c.category === 'minor' ? 0 : 1);
  return { ...own, combined: true, calamities: [...own.calamities, ...others].sort((a, b) => minorFirst(a) - minorFirst(b) || a.stack - b.stack) };
}
const COMBINED: Record<RuleSet, RuleData> = { we: combined('we'), fe: combined('fe') };

/** The games chosen on the start screen; each box of a bigger game is chosen under it. */
export const TOP_BLOCKS = (Object.keys(BLOCKS) as BlockId[]).filter((id) => !BLOCKS[id].partOf);

/** A game and its boxes, in order: just the game itself when it has none. */
export function blockParts(id: BlockId): BlockId[] {
  return [id, ...(Object.keys(BLOCKS) as BlockId[]).filter((b) => BLOCKS[b].partOf === id && !BLOCKS[b].combination)];
}

/** The range a player count falls in, or the nearest one below for a count the game doesn't have. */
export function playerCountRange(block: BlockId, playerCount: number): PlayerCount {
  const { playerCounts } = BLOCKS[block];
  return playerCounts.findLast((p) => p.value <= playerCount) ?? playerCounts[0];
}

/** The exact counts to choose from when sharing a game: none when its range says enough. */
export function exactCounts(block: BlockId, playerCount: number): number[] {
  const { value, max } = playerCountRange(block, playerCount);
  return BLOCKS[block].combination && max > value ? Array.from({ length: max - value + 1 }, (_, i) => value + i) : [];
}

/** The Mega Empires games for this many players, one for each way of combining the boxes. */
export function combinationsFor(playerCount: number): BlockId[] {
  return (['mega', 'silk', 'silk3'] as const).filter((id) => BLOCKS[id].playerCounts.some((p) => p.value <= playerCount && playerCount <= p.max));
}

/** Every player count a game on the start screen offers: Mega Empires' run on through its combinations. */
export function playerCountsFor(top: BlockId): readonly PlayerCount[] {
  return top === 'mega' ? [...BLOCKS.mega.playerCounts, ...BLOCKS.silk3.playerCounts] : BLOCKS[top].playerCounts;
}

/**
 * The trade block a nation sits in, in a Mega Empires game: its own box's, but for the rulebooks'
 * exceptions at some player counts, which Mega Games' client keeps. Null in other games, for an
 * unknown nation, and with 10 or 11 players, when there are no blocks.
 */
export function tradeBlock(block: BlockId, playerCount: number, nation: string): TradeBlock | null {
  const { combination } = BLOCKS[block];
  const civ = nationByName(nation)?.civ;
  return combination && civ ? seatBlock({ edition: 'mega-empires', combination, playerCount }, civ) : null;
}

/**
 * The id a seat plays under: in a game with The Far East and another block, the side with its
 * nation's Advances. Any other game, or an unknown nation, keeps the id given.
 */
export function seatGame(block: BlockId, playerCount: number, nation: string): BlockId {
  const { sides } = BLOCKS[block];
  const at = sides && tradeBlock(block, playerCount, nation);
  return at ? (at === 'far_east' ? sides!.fe : sides!.we) : block;
}

/**
 * Whether two games are one for a shared game: the same, or a box and the game it's part of
 * (a shared Far East game can be tracked as its North or South box). Mega Empires' combinations,
 * and the two sides of one, are different games to a phone.
 */
export function sameGame(a: BlockId, b: BlockId): boolean {
  if (BLOCKS[a].combination || BLOCKS[b].combination) return a === b;
  return a === b || BLOCKS[a].partOf === b || BLOCKS[b].partOf === a;
}

/** Whether two games can be at one table: the same game, or the two sides of one. */
export function sameTable(a: BlockId, b: BlockId): boolean {
  return sameGame(BLOCKS[a].sides?.we ?? a, BLOCKS[b].sides?.we ?? b);
}

/** The Far East box's nations that also join The East, and The West and The East together, from The Silk Road. */
const HIMALAYA = ['zhangzhung', 'tibet'].map((id) => buildingById(id)!);

/** Whether Zhangzhung and Tibet can play: The East with 10 or 11 players, or The West and The East with 19 or 20. */
const addsHimalaya = (block: BlockId, n: number) => (block === 'east' && (n === 10 || n === 11)) || (block === 'mega' && n >= 19);

/**
 * The special buildings in this game: its nations' own in The West, The East and Mega Empires.
 * Every Far East game uses all twelve, whichever nations are playing. From The Silk Road, games
 * with The Far East and another block use all thirty; The East with 10 or 11 players, and The West
 * and The East with 19 or 20, use both their boxes' and those of Zhangzhung and Tibet.
 */
export function buildingsIn(block: BlockId, playerCount = 0): SpecialBuilding[] {
  if (BLOCKS[block].sides) return SPECIAL_BUILDINGS;
  if (addsHimalaya(block, playerCount)) return [...buildingsFor('we'), ...HIMALAYA];
  return BLOCKS[block].rules === 'fe' ? buildingsFor('fe') : nationsIn(block);
}

/**
 * The nations to choose from in this game, each by its building. The West has the nine odd A.S.T.
 * numbers and The East the nine even ones; Mega Empires has all eighteen. The Far East's North
 * and South boxes have five nations each, with Tibet the eleventh in the two together; Zhangzhung
 * is only a building there. Without a player count, the nations The Silk Road adds are left out.
 */
export function nationsIn(block: BlockId, playerCount = 0): SpecialBuilding[] {
  if (BLOCKS[block].combination === 'west-east-far-east') return SPECIAL_BUILDINGS;
  if (BLOCKS[block].combination === 'east-far-east') return [...nationsIn('east'), ...buildingsFor('fe')];
  if (addsHimalaya(block, playerCount)) return [...nationsIn(block), ...HIMALAYA];
  const all = buildingsFor(BLOCKS[block].rules);
  const nations = BLOCKS[block].nations;
  if (nations) return all.filter((b) => nations.includes(b.id));
  if (block === 'west') return all.filter((b) => b.ast % 2 === 1);
  if (block === 'east') return all.filter((b) => b.ast % 2 === 0);
  if (BLOCKS[block].rules === 'fe') return all.filter((b) => b.id !== 'zhangzhung');
  return all;
}

/** The nations this phone's player can be: in a game with two sets of Advances, those with this side's. */
export function nationsOnSide(block: BlockId, playerCount: number): SpecialBuilding[] {
  return nationsIn(block, playerCount).filter((n) => seatGame(block, playerCount, n.civ) === block);
}

/** A building by id, only if it belongs to this game. */
export function buildingIn(block: BlockId, id: unknown, playerCount = 0): SpecialBuilding | undefined {
  const b = typeof id === 'string' ? buildingById(id) : undefined;
  return b && buildingsIn(block, playerCount).includes(b) ? b : undefined;
}

export function rulesFor(block: BlockId): RuleData {
  const { rules, sides } = BLOCKS[block];
  return sides ? COMBINED[rules] : RULES[rules];
}
