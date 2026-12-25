# Deploys and releases

## Deploys

Deployed on Netlify (`netlify.toml`). To save deploys on the free plan, only one thing
deploys automatically:

- `production` deploys https://megatracker.torontomegaempires.com. It only moves when a release
  merges, so players see new features once they are released.
- Merging to `main` does not deploy. To try the current branch on a real site before a release,
  run `npm run deploy:staging`: it builds locally and publishes a draft deploy to
  https://staging--megatracker.netlify.app (never to production). It needs the Netlify CLI
  (`npm i -g netlify-cli`), `netlify login` and `netlify link` once, and uses the Branch deploys
  environment variables, so point their `VITE_MEGAGAMES_URL` at a Mega Games other than production's
if games played there shouldn't land in a group's records.
- Pull requests don't get a deploy preview by default. To get one, push a commit with
  `[preview]` in its message (for example `git commit --allow-empty -m "Build preview [preview]"`);
  Netlify skips the build otherwise. Previews use the Deploy Previews environment variables.

## Versions

Megatracker uses [semantic versioning](https://semver.org/); the version lives in
`package.json` and is stamped into each build with the git commit it came from.

- In the app: Menu shows `Megatracker v1.2.3 (abc1234)`; About shows the build date too.
- From the command line: `curl https://megatracker.torontomegaempires.com/version.json`

## Cutting a release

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
