# Changelog

All notable changes to Megatracker. Versions follow [Semantic Versioning](https://semver.org/):

- **major**: a change that breaks saved games or removes something players rely on
- **minor**: a new feature or screen
- **patch**: fixes and small tweaks

The live version shows in the app (Menu, and About) and at `/version.json` on the site.

## [Unreleased]

## [0.22.0] - 2026-12-24

### Changed
- You no longer choose a nation before starting a game: you go straight in, and choose it any time before you end turn 1. If you haven't by then, ending the turn asks for it.
- In a shared game, the host can start, and you can join, without a nation. You can also change yours until you end turn 1. The table waits for anyone still choosing; the host can start the next turn without them, or remove them from the Game tab.
- In a game with The Far East and another block, choosing a nation from the other side switches your Civilization Advances and calamities, and keeps your board, treasury and trade cards.

## [0.21.1] - 2026-12-24

### Changed
- The A.S.T. guide in the Menu now uses the name Archaeological Succession Timeline.

## [0.21.0] - 2026-12-24

### Added
- Shared games have a lobby. After joining with the code, you see who's in and which nations are taken, and choose yours there. The host starts the game when the table is ready; anyone still choosing, or who joins late, goes straight in once they have a nation.
- When joining a shared game you can sign in to Mega Games, so the game is listed with yours. It's optional: a name is enough.

### Changed
- The first screen has three buttons: Start a game, Create a shared game and Join a shared game. Starting a game asks for your nation as its last step, and you can still change it later.
- In a shared game, your nation can't change once the game has started. If it's wrong, the host can remove you so you can join again; your Advances and credits stay on your phone.

## [0.20.1] - 2026-12-24

### Fixed
- The Far East with 7 or 8 players starts with no credits, as its rulebook says. 6 and 7–8 players are now separate choices, and only 6 players start with 5 credits in each color. A game you already started keeps its credits.

## [0.20.0] - 2026-12-23

### Changed
- Player counts that play alike share one button again: Mega Empires has seven, from 10–11 to 30, and The East has 10–11. Only creating a shared game of Mega Empires asks for the exact number, which decides the block some nations belong to.

## [0.19.0] - 2026-12-23

### Added
- Mega Empires now goes up to 30 players. Pick the exact number, and with 12 to 20 choose West + East or East + Far East; with 21 or more, all three blocks play. Your nation decides whether you buy The West and The East's Civilization Advances or The Far East's.
- The East can be played with 10 or 11 players, with Zhangzhung and Tibet.
- Games with The Far East and another block use The Silk Road's trade cards, special buildings, hand limit and Late Iron Age bonus, and Advances that work differently there say so. In Mega Empires, the Calamities tab says how many calamities you may keep.
- Shared games of Mega Empires now send your Civilization Advances to Mega Games.

## [0.18.0] - 2026-12-23

### Changed
- Shared games now send Mega Games the colours you chose for free credits, and the credit tokens The Four Arts gives up and Mechanical Clock and Esoteric Doctrine gain or exchange, so its credit figures match yours.

## [0.17.0] - 2026-12-23

### Changed
- Shared games of The Far East, including North and South, now send your Civilization Advances to Mega Games, as games of The West and The East already do.
- Creating a shared game now offers Sign in to Mega Games right under the game name, and it no longer waits for your name and nation to be filled in.
- After you sign in to Mega Games, Create a shared game lists your group's players so you can tap which one you are, or type a different name. The name you used last time is filled in for you.

### Fixed
- The Far East now follows the draft rulebooks:
  - A game with only the South box uses South's own commodity cards, from Nuts to Amber.
  - You can choose Tibet, the eleventh nation. Zhangzhung is no longer offered as a nation, but its building still is, and North and South games now offer all 12 special buildings.
  - The Expert A.S.T.'s last age needs all 15 Advances priced under 100, not 17, so you can reach it.
  - The Pinnacle Temple counts as a city toward A.S.T. requirements.
  - Administrative System lets you collect tax at rate 3.
  - Pirate Invasion has two secondary victims with 5 or more players.
- Drawn calamities are listed in the right order: in each stack, the non-tradeable one comes before the tradeable one.
- With 12 or more players, the hand limit starts at 9 cards instead of 8.
- In shared games with 12 or more players, two players from different trade blocks who reach the Late Iron Age both get the 5 VP bonus.

## [0.16.0] - 2026-12-16

### Added
- Your cities, population, treasury and stock show under the credits on every tab. Tap them to open Your board: This turn for what you do each turn, Adjust board to change the numbers. Stock is what's left of your 55 tokens off the map and out of your treasury, and turns red if the counts add up to more than 55. Values you haven't changed since an earlier turn fade, with the turn they were set on (T3), as a reminder to check them.
- Your board's This turn walks through a turn: collect tax, expand population, boats, build cities, then city support.
  - Tax is cities × rate from stock into treasury, with the rates Coinage and Monarchy allow and the cities School of Principle exempts. It warns of a tax revolt when stock runs short, and isn't offered with no cities.
  - Expansion doubles your population, or adds what stock has left when it can't. The population on the map afterwards is your census.
  - Boats are built during movement, so they come before cities. Build one for 2 population, 1 population and 1 treasury, or 2 treasury (4 a turn, 4 in all). Each boat from an earlier turn has a row to keep it for 1 population or 1 treasury, or destroy it.
  - Build cities on city sites (6 tokens) and in the wilderness (12), with tokens going from the map back to stock. Paddy Field Farming adds a token to each city; Architecture, Temple Construction and Standardization let you pay part from treasury. The Cities tab has a Build cities button.
  - City support shows whether the population on the map supports your cities, and if not, reduces them one at a time.
  - Every step has its own Undo.
- A turn counter and an End turn button on the Game tab and at the bottom of Your board. It shows your cities, population and treasury to check, and whether your succession marker moves or stays, using your nation's own row of the Basic or Expert A.S.T. (for example "Stay on space 5 · Space 6 needs 3 cities ✗ (you have 2)"). Under the Expert A.S.T., a player with no cities goes back one space once past the Stone Age.
- In a shared game, the turn moves on for everyone once every player has ended it. The Game tab shows each player's turn, who the table is waiting for, and anyone behind. You can undo ending your turn, the host can start the next turn without a player who has left, and a phone that joins late catches up.
- Shared games show the order of movement from everyone's census: largest population first, ties to the nation earlier on the A.S.T., and nations holding Military (or Military Strategy in The Far East) after everyone without. Anyone who hasn't counted yet is listed apart.
- In a shared game, your population, treasury and turn go to Mega Games with your score, and your board after tax, the census, city building and the end of each turn is kept there turn by turn.
- After you resolve your last calamity, a dialog asks for the cities and population you have left.

### Changed

- Buy on the Advances tab is no longer disabled when you are short of funds. It turns red, and tapping it asks you to confirm buying anyway. Nothing is taken from your hand or treasury, so adjust them afterwards.
- About no longer says your game is saved on this device only: in a shared game, your name, nation and progress also go to Mega Games.
- Counting population "In stock" (it was "In reserve") now leaves your treasury out, so the map count stays right when you hold treasury.

## [0.15.0] - 2026-12-07

### Added

- Report a problem, wrong rules data or an idea from the Menu (Report a problem or send an idea), with no GitHub account. Leave your email if you'd like a reply, and turn on Include my game to show us what you see. Without a signal it's kept on your phone and sent when you're back online.

## [0.14.2] - 2026-12-04

### Changed

- The suggested payment when buying now turns in a complete set of cards before spending treasury, and keeps partial sets in your hand to keep growing.

## [0.14.1] - 2026-12-04

### Changed

- Buying now spends only what the cost needs, treasury first, and turns in extra commodity cards only to get you down to your hand limit. A new confirmation shows what you spend and keep, and lets you change it. You can't buy without enough funds.
- Creating or joining a shared game now has you tap your nation from the same colored list, in A.S.T. order, as choosing your nation elsewhere. When joining, nations other players already have aren't offered.

## [0.14.0] - 2026-12-03

### Added

- A calamity's details now show what it does to you with the Advances you own: damage, cities reduced, unit points and so on, in green where your Advances make it better than normal and red where they make it worse.
- Pick the calamities you drew on the Calamities tab, then tap Resolve to step through them in order: minor calamities first by stack number, then major ones by stack number, tradeable before non-tradeable.

## [0.13.1] - 2026-12-03

### Changed

- Extra trade cards, the stacks you can buy more trade cards from and their prices, are now at the top of the Trade tab instead of the Specials tab.

## [0.13.0] - 2026-12-03

### Added

- The Far East – North and The Far East – South, for 3 to 5 players each: choose The Far East, then North, South or Both. Both is now for 6 to 11 players. North has Mongol, Heian, Ming, Tang and Song; South has Majapahit, Đại Việt, Srivijaya, Khmer and Sulawesi.

## [0.12.0] - 2026-12-02

### Added

- Create a shared game straight from the start screen, below Join.
- Record a shared game in your group's results: sign in to Mega Games when creating it and pick the group (or skip it for a game no group records).
- A new shared game gets a name (a suggestion you can change) and today's date, and you choose whether it's public or unlisted on Mega Games.
- After a game ends, the host's phone links to it on Mega Games, or, for a game not in a group, offers the link to add it to a group's records.

### Fixed

- When Mega Games won't let the host end a game that was added to a group after it started, the Game tab says a recorder can end it instead of showing an error.

## [0.11.0] - 2026-12-02

### Changed

- Shared games now run on Mega Games, the group's game records site, so finished games can go straight into the group's records. Games started before this version can't be continued: start a new shared game after updating.

### Added

- Shared games work without signal: changes made offline are kept on your phone, even if you reload, and sent in order when the connection is back. The Game tab shows how many are waiting, with a button to try again. If the host ends the game while offline, it ends once their phone is back online.

## [0.10.0] - 2026-12-02

### Added

- Cultural Heritage: in The Far East at 3 and 4 players you start with the Cultural Heritage card. On the Trade tab, tap "Use it this turn" to count it as one missing card of an incomplete commodity set, up to that set's maximum. It is discarded when you buy. The West and The East offer it as an optional module at 3 and 4 players, chosen when you start the game or later in the menu.

### Changed

- Bonus credits on Advance cards no longer show a + sign; the - signs stay.

## [0.9.1] - 2026-11-29

### Fixed

- The tab bar icons are now spaced evenly across the full width instead of bunching to the left.

## [0.9.0] - 2026-11-29

### Added

- The Advances list shows each card's special bonus beside its credits: a free science card under 100 (Anatomy), a 40 discount (Library), and free credits of your choice (Monument, Written Record, Literature, Moveable Type Printing, Paper Money, The Four Arts).

## [0.8.0] - 2026-11-28

### Added

- Tap the header to choose your nation (listed in AST order, in its token color) and your era, from Early Bronze Age to Late Iron Age. The header shows both.
- With Special Buildings on, the Special Building is an item in the Advances list (3/5 VP, sorted as 5). After you buy it, pick which building it is, with your nation's already selected.
- Buildings you control are listed with your owned Advances, with their VP to you (not added to the Advances VP total).

### Changed

- The Goal tab is gone. Add Advances to your goal from an Advance’s details, and use the Goal filter on the Advances tab to see them and remove them.

## [0.7.0] - 2026-11-27

### Added
- Add Megatracker to your phone's home screen and it gets the Megatracker icon and opens like an app.

## [0.6.0] - 2026-11-26

### Added
- Commodity cards on the Trade tab show the colour of the printed card. The Far East's colours are a best guess until we can check them against the cards.
- Choose light or dark mode in the Menu, or let it follow your device.

## [0.5.0] - 2026-11-26

### Changed
- Advances are sorted by cost unless you pick another order.
- The tabs are now in the order Advances, Goal, Cities, Trade, Calamities, Specials, Game.
- The special buildings' Trade benefit is its own paragraph on the Cities tab.
- Calamity effects show as a red − (worse) or a green + (better) instead of arrows.
- The start screen asks which game you're playing: The West, The East, The Far East or Mega Empires (10–18 players), each with its own player counts. The Far East offers 3, 4, 5, 6–8 and 9–11.

### Added
- Turn on the Special Buildings expansion when you start a game, in any game, including The Far East's 12 nations and their buildings.
- Nations show their token color next to their name in a shared game's standings and on the Cities tab.
- The header shows your nation's name on a pill in its color instead of the game's name once you've joined a shared game, or picked your civilization for Special Buildings.
- An Advance's green + calamity tag is filled in when it would help against a calamity your owned Advances currently make worse.

### Fixed
- With 12 or more players (the Mega Empires split decks), every trade card counts toward both the West and East blocks' sets, so Iron goes up to 8 cards rather than 4. The split only decides where a card is drawn.

## [0.4.0] - 2026-11-26

### Added
- Shared games: one player creates a game on the new Game tab and everyone else joins with its four-character code or a join link. Each phone shows every nation's score, rank and the A.S.T. era it has reached, updated live as players change them, and the host ends the game to save the final standings.
- Enter your A.S.T. position on the Game tab. Scores are Advance VP + cities + 5 per A.S.T. space moved + special-building VP, plus 5 VP for the only nation to reach the Late Iron Age.

### Changed
- The About page links to Megatracker's source code on GitHub and drops the group subtitle and the note about commercial licensing.
- About now has a "Report a problem" link that opens Megatracker's GitHub issue forms, with your app version filled in.

## [0.3.0] - 2026-11-26

### Added
- Your purchase now shows how it is paid for, such as "Pay with Fruit 24, Treasury 7": every set you aren't keeping, then the treasury tokens still needed.
- The Special Buildings expansion (The West and The East): turn it on in the Menu. On the Cities tab, below city building, pick your civilization and A.S.T. era, add a building to your purchase (30, 40 or 50, and Library can discount it) or mark one already built, and track the buildings you control. Their VP (2 for owning, 1 per building controlled, 2 more for your civilization's) are shown there, apart from your Advances VP. On the Trade tab you can sacrifice controlled buildings as cards of incomplete sets, placed where they add the most alongside Trade Empire; the Calamities tab offers your building's sacrifice against a calamity.

### Changed
- The VP at the top of the screen now says "Advances" beside it: it counts only your Advances.
- Extra trade cards (the stacks you can buy from and their token prices) moved from the Trade tab to the top of the Specials tab, without the cities count; the Trade tab now starts with your hand.
- Commodity sets you save for next turn are now "kept" rather than "held": tap Keep on the Trade tab.

### Removed
- The Goal tab's Ideas (Advances suggested by theme, such as Cheaper Advances or the next AST age). Add Advances to your goal with "Add to goal" in an Advance's details.

## [0.2.0] - 2026-11-26

### Added
- Goal tab: plan the Advances you want to buy over the game. It shows how many are left, what they cost today and the VP you'll have when done, and you can buy them from there. Ideas by theme (Cheaper Advances, More treasury, Trade cards, the next AST age and the rest) help you add to it, as does "Add to goal" on any Advance's details. Advances on your goal are flagged on the Advances tab.
- Advance rows show the credits each card gives as small boxes in its colours, under the name.
- Trade Empire (West/East) and Silk Routes (Far East) now count toward funds: the Trade tab counts the 1 commodity card that adds the most as a missing card of an incomplete set, and says which card it used.

### Changed
- Advances tab: Show, Sort and Funds now share one row at the top, so the list starts much higher on the screen. "Nearly affordable" is now "Within reach", and the sort names are shorter.
- Advances tab: the "By goal" filter is now "Goal" and shows the unowned Advances on your goal. Its themes moved to the Goal tab as ideas.
- Trade tab redesigned: alongside the extra stacks you can buy from, pick the commodity cards in your hand by name and count, enter your treasury, and hold sets back for next turn. Funds to spend on Advances are worked out from these, replacing the Funds sheet; buying turns in the cards you didn't hold and only the treasury still needed.
- Player count choices are now 3, 4, 5, 6, 7–8, 9, 10–11, 12, 13–14 and 15–18, one per trade card deck, so the Trade tab lists the commodities your block actually uses. Starting credits are unchanged.
- Advances tab: discounted advances now show the discount in red (e.g. −15) instead of the crossed-out original price, with the owned chain card's name beside it when a chain discount applies.

### Fixed
- The line under the selected tab no longer jumps up into the icon when Chrome on Android hides its bottom bar as you scroll.

## [0.1.2] - 2026-11-25

### Changed
- Cities tab: population tokens can now be typed in, and counted either on the map or as what's left in reserve out of 55, whichever is quicker to count.

## [0.1.1] - 2026-11-25

### Changed
- Player count choices are now 3, 4, 5, 6, 7–11, 12 and 13+ (replacing "Other"); 7–11 and 13+ start with no credits.
- The header shows only the block name; the player count / "Custom game" text after it is gone.

## [0.1.0] - 2026-11-25

### Added
- First release: rebuild of the Mega Empires Calculator for the Toronto group, with West/East and Far East rules.
- Advances list with costs after credits and chain discounts, filters, sorting, purchase bar and once-per-turn buying.
- Extra-credit choices, Anatomy and Primal Philosophy free picks, funds entry, AST guide.
- Cities, Trade, Calamities and Specials tabs; game saved on the device.
- "Card Face" design, light and dark schemes.
- Version number and build commit shown in the app and published at `/version.json`.
