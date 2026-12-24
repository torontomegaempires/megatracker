# Megatracker

A phone-friendly purchase and game tracker for the **Toronto Mega Empires** group.

It starts from the [Mega Empires Calculator](https://calculator.mega-empires.com/) by
[Matt Crawford](https://crawdad.neocities.org/MCA2/about.html) — same rules data and
calculations — with a new interface. Group-specific enhancements will be added on top.

## What it does

- **Advances** — pick your game (The West, The East, The Far East, or Mega Empires for 10 to 30
  players, with the blocks it combines), player count and whether you use the Special Buildings expansion; see every
  Civilization Advance with your current cost after credits and chain discounts. Filter by
  unowned / affordable / nearly affordable / goal, sort by cost, VP, value, chains and more.
  Advances on your goal are flagged.
  Add Advances to a purchase, see the total (including Library's discount) against the funds
  you entered, then buy once per turn. Buying spends only what the cost needs: complete sets first (they can't grow any more),
  then treasury, keeping partial sets (more cards only to get down to your hand limit), and you confirm or change the payment first.
- **Credits and VP** — face credits are added automatically; extra-credit choices
  (Monument, Written Record, The Four Arts, Literature, Paper Money, Movable Type Printing)
  and free picks (Anatomy, Primal Philosophy) are walked through step by step.
- **Funds** — the commodity cards in your hand (value × cards² per commodity) and treasury (doubled with Mining / Treasure Voyages), minus any sets kept for next turn.
- **Board** — your cities, population on the map, treasury and stock (the rest of your 55
  tokens) under the credits on every tab; tap to change them or your A.S.T. position.
- **Cities** — how many cities you can build and support from your tokens. With the Special
  Buildings expansion on (West/East), also your special building and the ones you control.
- **Trade** — which trade card stacks you can buy extra cards from and for how many tokens, then
  your hand of commodity cards, treasury and kept sets.
- **Calamities** — every calamity with the Advances that help or hurt you.
- **Goal** — the Advances you plan to buy over the game: how many are left, what they cost
  today and the VP you'll have when done. Add to it from any Advance's details.
- **Specials** — your owned special abilities, with one-tap use where the app can help.
- **Special buildings** — optional (West/East), on the Cities tab: build one with your Advances,
  track the ones you control and their VP, and sacrifice them for funds or against a calamity.
- **AST guide** — optional Basic/Expert Archaeological Succession Timeline progress.
- **Game** — shared games: one player creates a game and the rest join with its code. Every
  phone shows each nation's score (Advance VP + cities + 5 per A.S.T. space moved +
  special-building VP + the 5 VP Late Iron Age bonus), rank and A.S.T. era.

Each player's game is saved in the browser on their device (localStorage). Shared games also
send a summary (owned Advances, cities, A.S.T. position, special buildings) to
[Mega Games](https://megagames.torontomegaempires.com), the group's game records site.

## Development

Shared games use the Mega Games live-game API through the public npm package
[`@torontomegaempires/megagames-client`](https://www.npmjs.com/package/@torontomegaempires/megagames-client).
Installing it needs no token. If npm still looks for it on GitHub Packages, remove the
`@torontomegaempires:registry` line from your `~/.npmrc`.

```bash
npm install
npm run dev      # http://localhost:5173, shared games on an in-memory mock of Mega Games
npm test         # rules engine, offline queue and Mega Games mapping tests (Vitest)
npm run build    # type-check and build to dist/
```

`VITE_MEGAGAMES_URL` picks the server: unset, `npm run dev` uses the package's in-memory mock
(games last until the page reloads, and only that tab sees them; type `megagamesOffline = true` in
the browser console to try the offline queue) and builds use
https://megagames.torontomegaempires.com. Set it to a URL (for example a Mega Games preview) or to
`mock`.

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

- `src/data/` — Advance, calamity and interaction data, generated from the original
  calculator by `scripts/import-calculator-data.mjs`; `index.ts` links it into chains etc.
- `src/engine/` — pure game logic (state, reducer, costs, filters, guides) with tests.
- `src/state/` — React store and persistence.
- `src/views/`, `src/components/` — UI.
- `src/engine/standings.ts` — shared-game scoring, ranking and A.S.T. eras; `src/shared/` —
  Mega Games: the API client set-up and mapping, the offline queue and live updates.

Deployed on Netlify (`netlify.toml`). To save deploys on the free plan, only one thing
deploys automatically:

- `production` deploys https://megatracker.torontomegaempires.com. It only moves when a release
  merges, so players see new features once they are released.
- Merging to `main` does not deploy. To try the current branch on a real site before a release,
  run `npm run deploy:staging`: it builds locally and publishes a draft deploy to
  https://staging--megatracker.netlify.app (never to production). It needs the Netlify CLI
  (`npm i -g netlify-cli`), `netlify login` and `netlify link` once, and uses the Branch deploys
  environment variables, so point their `VITE_MEGAGAMES_URL` at a Mega Games other than production's
if games played there shouldn't land in the group's records.
- Pull requests don't get a deploy preview by default. To get one, push a commit with
  `[preview]` in its message (for example `git commit --allow-empty -m "Build preview [preview]"`);
  Netlify skips the build otherwise. Previews use the Deploy Previews environment variables.

## Versions and releases

Megatracker uses [semantic versioning](https://semver.org/); the version lives in
`package.json` and is stamped into each build with the git commit it came from.

- In the app: Menu shows `Megatracker v1.2.3 (abc1234)`; About shows the build date too.
- From the command line: `curl https://megatracker.torontomegaempires.com/version.json`

## Making changes

`main` is protected: every change goes through a pull request. Before it can merge, the
branch must be up to date with `main` and the **Test and build** check (tests, type check
and production build) must pass. Merging does not deploy anything; players only get changes when a release is cut.

1. `git fetch origin`, then branch from `origin/main`. Make the change, and add a line under
   `[Unreleased]` in `CHANGELOG.md` if players will notice it.
2. Push the branch and open a pull request (`gh pr create`).
3. Merge it once the check passes. If GitHub says the branch is out of date, update it
   (the **Update branch** button, or rebase onto `origin/main`) and let the check run again.

If a release merges while your branch is open, it renames `[Unreleased]`, and your changelog
line can merge into the released section without a conflict. The check fails a pull request
whose changelog lines end up outside `[Unreleased]`; move them back under it.

Instructions for coding agents are in [CLAUDE.md](CLAUDE.md).

To release what has merged since the last version, run one of these from a clean checkout:

```bash
npm run release:patch   # fixes, small tweaks      0.1.0 -> 0.1.1
npm run release:minor   # new features              0.1.0 -> 0.2.0
npm run release:major   # breaks saved games etc.   0.1.0 -> 1.0.0
```

Each cuts a `release/vX.Y.Z` branch from `origin/main`, runs the tests and type check,
bumps `package.json`, dates the `[Unreleased]` section of the changelog, commits
"Release vX.Y.Z", pushes, and opens a pull request. When it merges, the Tag release workflow
tags `vX.Y.Z` on `main` and moves the `production` branch to it, which deploys the release to
players. Nobody pushes to `production` by hand. Its ruleset blocks deleting it and force
pushes, so it can only move forward, but it doesn't stop someone with write access pushing to
it, so leave that to the workflow.

If a Tag release run fails after a release merges, fix the cause, then start the workflow by
hand from `main` (Actions > Tag release > Run workflow). It tags `main`'s version if the tag is
missing and moves `production` to it.

## Reporting problems

Found a bug, a wrong Advance or calamity value, or have an idea? In the app, open the Menu and
choose **Report a problem or send an idea**: no account needed. It goes to Mega Games' feedback
inbox (`POST /api/v1/feedback`, through the client package's `sendFeedback`) with the version,
build, tab, game, player count and browser, an optional reply email and, if the player turns on
"Include my game", the saved game. Without a signal it waits in localStorage
(`src/shared/feedback.ts`) and is sent at the next start or when the phone is back online. In
development it goes to the in-memory mock.

You can also open an issue with one of the
[issue forms](https://github.com/torontomegaempires/megatracker/issues/new/choose); include the
app version from the Menu or About.
Contributions are shared under the same [CC BY-NC-SA 4.0](https://creativecommons.org/licenses/by-nc-sa/4.0/)
licence as the rest of Megatracker (see [CONTRIBUTING.md](CONTRIBUTING.md) for pull requests).

## License

Megatracker adapts the Mega Empires Calculator, which is licensed to users under
[CC BY-NC-SA 4.0](https://creativecommons.org/licenses/by-nc-sa/4.0/). Megatracker is
released under the same license — see [LICENSE.md](LICENSE.md). Megatracker © 2026 Rob McArthur;
portions adapted from the calculator © Matt Crawford. Mega Empires is a game by
Mega Empires / Colossus Games; this is an unofficial fan tool.
