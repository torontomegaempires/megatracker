// A name the create sheet suggests for a new shared game, such as "Gilded Trireme". The host can
// type their own; the name is how the game is found later on Mega Games.

const FIRST = [
  'Amber', 'Ancient', 'Bronze', 'Crimson', 'Distant', 'Eternal', 'Fertile', 'Gilded', 'Golden', 'Hidden',
  'Iron', 'Marble', 'Mighty', 'Painted', 'Restless', 'Rising', 'Sacred', 'Shining', 'Silent', 'Sunken',
  'Wandering', 'Western', 'Eastern', 'Northern', 'Southern', 'Copper', 'Ivory', 'Jade', 'Obsidian', 'Royal',
];

const SECOND = [
  'Aqueduct', 'Caravan', 'Chariot', 'Citadel', 'Colossus', 'Delta', 'Dynasty', 'Empire', 'Granary', 'Harbor',
  'Lighthouse', 'Monolith', 'Oasis', 'Oracle', 'Papyrus', 'Pharaoh', 'Pyramid', 'Scribe', 'Senate', 'Steppe',
  'Temple', 'Trireme', 'Ziggurat', 'Frontier', 'Kingdom', 'Satrap', 'Archive', 'Bazaar', 'Courier', 'Forum',
];

/** The longest game name Megatracker sends. */
export const GAME_NAME_MAX = 60;

/** A random two-word name; `random` is for tests. Never the same as `avoid`, so "another" always changes it. */
export function suggestGameName(random: () => number = Math.random, avoid?: string): string {
  const pick = (list: string[]) => list[Math.min(list.length - 1, Math.floor(random() * list.length))];
  for (let i = 0; i < 10; i++) {
    const name = `${pick(FIRST)} ${pick(SECOND)}`;
    if (name !== avoid) return name;
  }
  return `${FIRST[0]} ${SECOND[0]}` === avoid ? `${FIRST[1]} ${SECOND[1]}` : `${FIRST[0]} ${SECOND[0]}`;
}

/** Today's date on this phone, as Mega Games records a game's played date (YYYY-MM-DD). */
export function localDate(now: Date = new Date()): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
}

export const GAME_NAME_WORDS = { FIRST, SECOND };
