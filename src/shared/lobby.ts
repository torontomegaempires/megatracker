// Who is in a shared game before it starts on this phone, and which nations are left to choose.
import type { SpecialBuilding } from '../data';
import { nationByName, nationsByAst, nationsIn, seatGame } from '../data';
import type { GameState } from '../engine/game';
import type { TableView } from './megagames';

export interface LobbyPlayer {
  seat: number;
  name: string;
  host: boolean;
  /** Null until they choose. */
  nation: string | null;
}

/** Everyone in the game, in the order they joined. */
export function lobbyPlayers(view: Pick<TableView, 'standings' | 'waiting'>): LobbyPlayer[] {
  return [
    ...view.standings.map(({ seat, name, host, nation }) => ({ seat, name, host, nation })),
    ...view.waiting.map((w) => ({ ...w, nation: null })),
  ].sort((a, b) => a.seat - b.seat);
}

/** The nations of this game still free to pick, in A.S.T. order: those no one at the table has taken. */
export function freeNations(block: GameState['block'], playerCount: number, taken: string[]): SpecialBuilding[] {
  const takenIds = new Set(taken.map((t) => nationByName(t)?.id ?? t.trim().toLowerCase()));
  return nationsByAst(nationsIn(block, playerCount)).filter((n) => !takenIds.has(n.id) && !takenIds.has(n.civ.toLowerCase()));
}

/**
 * The nations this seat can choose: those no one else has. A host sharing the game their phone
 * already tracks keeps to nations that buy the Advances it holds.
 */
export function nationChoices(view: TableView, seat: { seat: number; host: boolean; block: GameState['block']; playerCount: number }, sharing: boolean): SpecialBuilding[] {
  const taken = view.standings.filter((r) => r.seat !== seat.seat).map((r) => r.nation);
  const { block, playerCount } = seat.host ? seat : view;
  return freeNations(block, playerCount, taken).filter((n) => !seat.host || !sharing || seatGame(block, playerCount, n.civ) === block);
}

/**
 * The host still to choose before anyone else can, or null. Mega Games has one Far East game: only
 * the host's seat says whether the table plays its North or South box, and so which nations it has.
 */
export function hostChoosesFirst(view: TableView, seat: { host: boolean }): string | null {
  if (seat.host || !view.boxUnknown) return null;
  return view.waiting.find((w) => w.host)?.name ?? null;
}
