# Development notes

How Megatracker is put together. To get it running, see the [README](../README.md#build-it-yourself);
for pull requests, see [CONTRIBUTING.md](../CONTRIBUTING.md).

## Code layout

- `src/data/`: Advance, calamity and interaction data, generated from the original
  calculator by `scripts/import-calculator-data.mjs`; `index.ts` links it into chains etc.
- `src/engine/`: pure game logic (state, reducer, costs, filters, guides) with tests.
- `src/state/`: React store and persistence.
- `src/views/`, `src/components/`: UI.
- `src/engine/standings.ts`: shared-game scoring, ranking and A.S.T. eras.
- `src/shared/`: the Mega Games API client set-up and mapping, the offline queue and live updates.

## Mega Games server

Shared games use the live-game API of [Mega Games](https://megagames.torontomegaempires.com), through
the public npm package
[`@torontomegaempires/megagames-client`](https://www.npmjs.com/package/@torontomegaempires/megagames-client).
Installing it needs no token. If npm still looks for it on GitHub Packages, remove the
`@torontomegaempires:registry` line from your `~/.npmrc`.

`VITE_MEGAGAMES_URL` picks the server: unset, `npm run dev` uses the package's in-memory mock
(games last until the page reloads, and only that tab sees them; type `megagamesOffline = true` in
the browser console to try the offline queue) and builds use
https://megagames.torontomegaempires.com. Set it to a URL (for example a Mega Games preview) or to
`mock`.

## Shared games

How the Game tab uses the API (`src/shared/megagames.ts`, `src/state/shared.tsx`):

- The host creates a game, from the Game tab or the start screen, for the edition, with room for
  the top of the player-count range. It carries a name (a suggested two-word name the host can
  change), the phone's date as the played date, and whether it is public or unlisted on Mega Games.
  The creator token (to end the game or remove a nation) and each seat token stay on that phone.
- To record the game in a group, the host signs in to Mega Games (`src/shared/connect.ts`): the
  phone goes to Mega Games' `/connect/megatracker`, which signs them in, has them pick a group they
  can record for and sends them back with a single-use pass in the address's fragment; the create
  sheet's choices wait in localStorage meanwhile. The pass goes with the create, and is never kept.
  `VITE_MEGAGAMES_SIGNIN=off` hides it (for a Mega Games without that page). With the mock, the
  sign-in comes straight back with the mock's pass (`mock`, for the group `toronto`). Without signing in, the game isn't in a group; after it ends, the
  host's phone offers Mega Games' claim link to add it to a group's records.
- A new game opens in its lobby (`src/views/LobbyScreen.tsx`, `src/shared/lobby.ts`): everyone,
  the host included, joins with a name and may choose a nation there, and the host starts the game.
  Until then the seat is `entering`: no game starts on the phone. Late joiners go straight in.
- A nation can be chosen in the game, and changed until the phone's turn 1 ends (`NationSheet`; Mega
  Games refuses a change after that, and one from before 0.15 any change once the game has started).
  Ending a turn without one asks for it first. A seat with no nation is in the game's `waiting`:
  nothing is queued to save until it has one, and the table's turn waits for it. In a game with two
  sets of Advances, a nation of the other side switches the cards (`setNation` in
  `src/engine/game.ts`).
  The create sends the table's A.S.T. side and, for The Far East with 3 to 5 players, its box, so
  the lobby shows the right nations at once. A Mega Games before 0.13 sends neither back; joiners
  then wait for the host to choose first.
- Someone joining can sign in to Mega Games the same way as a host (`for=player`, no group), for a
  single-use pass that ties their seat to their account and fills in their name. With the mock it
  comes straight back as Ann, but the reload empties the mock, so the game's code is no longer found.
- Each seat saves its snapshot in the seat's `state`, so every phone scores the table the same way
  with `src/engine/standings.ts`; it also sends its score, cities, A.S.T. position and, for The
  West and The East, its Advances, for Mega Games' records.
- Saves go into an offline queue (`src/shared/outbox.ts`) kept in localStorage: they are sent in
  order, survive a reload, and the Game tab shows how many are waiting. A save waiting behind
  another replaces it (each holds the whole seat). Once the game has ended, saves still queued are
  dropped and the player is told; a seat the host removed, or a game that's gone, is forgotten.
- Changes arrive over Ably (`followGame`, subscribe-only tokens from the API); when Mega Games has
  no Ably key, the Game tab polls every 8 seconds instead.

## In-app feedback

**Report a problem or send an idea** in the Menu goes to Mega Games' feedback inbox
(`POST /api/v1/feedback`, through the client package's `sendFeedback`). It sends the version, build,
tab, game, player count and browser, an optional reply email and, if the player turns on "Include my
game", the saved game. Without a signal it waits in localStorage (`src/shared/feedback.ts`) and is
sent at the next start or when the phone is back online. In development it goes to the in-memory mock.
