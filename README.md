# Megatracker

A calculator and tracker for games of [Mega Empires](https://mega-empires.com/), made to be used on
your phone at the table.

**Use it at [megatracker.torontomegaempires.com](https://megatracker.torontomegaempires.com).**

Megatracker works out what each Civilization Advance costs you after credits, what you can afford
this turn and how many cities you can support. It keeps track of your Advances, credits and victory
points, and you can share a game so everyone sees the scores. It covers The West, The East, The Far
East and the combined games. See [the full list of features](docs/features.md).

## Based on the Mega Empires Calculator

Megatracker is based on the [Mega Empires Calculator](https://calculator.mega-empires.com/) by
[Matt Crawford](https://crawdad.neocities.org/MCA2/about.html), and uses its rules data and
calculations. If you find Megatracker useful, please
[buy Matt a coffee](https://buymeacoffee.com/crawford).

## Feedback and questions

- **Problems and ideas:** in the app, open the Menu and choose **Report a problem or send an idea**.
  You don't need an account. You can also
  [open an issue on GitHub](https://github.com/torontomegaempires/megatracker/issues/new/choose).
- **Questions:** email Rob McArthur at
  [info@torontomegaempires.com](mailto:info@torontomegaempires.com).

## Build it yourself

You'll need [Node.js](https://nodejs.org/) 22.12 or later.

```bash
git clone https://github.com/torontomegaempires/megatracker.git
cd megatracker
npm install
npm run dev
```

Then open http://localhost:5173. In development, shared games run on a mock server in the browser
and are lost when you reload.

To run the tests, or make a production build in `dist/`:

```bash
npm test
npm run build
```

A production build connects shared games to the live Mega Games site unless you
[point it somewhere else](docs/development.md#mega-games-server).

## Contributing

Contributions are welcome. Start with [CONTRIBUTING.md](CONTRIBUTING.md), which covers pull requests
and links to the notes on how the code works.

## License

Megatracker is shared under [CC BY-NC-SA 4.0](https://creativecommons.org/licenses/by-nc-sa/4.0/),
the same license as the calculator. See [LICENSE.md](LICENSE.md). It is an unofficial fan project.
