// The name the create sheet suggests for a new shared game, such as "Gilded Trireme": Mega Games'
// own word lists, so a suggestion reads like the names it gives games itself.
import { dateIn, randomGameName } from '@torontomegaempires/megagames-client';

/** A random two-word name, never the same as `avoid`, so "Another" always changes it. `random` is for tests. */
export function suggestGameName(random: () => number = Math.random, avoid?: string): string {
  let name = randomGameName(random);
  for (let i = 0; i < 10 && name === avoid; i++) name = randomGameName(random);
  return name;
}

/** Today's date on this phone's calendar (YYYY-MM-DD), as the game's played date. */
export function localDate(now: Date = new Date()): string {
  return dateIn(now, Intl.DateTimeFormat().resolvedOptions().timeZone);
}
