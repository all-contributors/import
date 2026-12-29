# Development

How to set up the import, run it on your computer, and what each script outputs. To better understand the data that we collect and why, check out our [README](README.md) file.

## Set up

You need:

- **Node.js** 22.22.0 or newer. With nvm, run `nvm use` to get the version we
  develop on.
- **pnpm** 12. Run `corepack enable` once to use the version pinned in
  `package.json`.

From the root of this repo:

```sh
pnpm install
```

## Authenticate with GitHub

The scripts call the GitHub API, so you need to sign in once. We recommend the
[GitHub CLI](https://cli.github.com/):

```sh
gh auth login
```

If you'd rather use a personal token, set `GITHUB_TOKEN` instead.

## Run the scripts

### Find new config files

```sh
pnpm find-files
```

Searches GitHub for `.all-contributorsrc` files we don't know about yet. It takes a
while, because GitHub limits how often you can search.

**Output:** new files are added to `data/source-files.csv`, and copies of files we
already know to `data/removed-files.csv`. A search result with a missing or invalid value
is logged as a warning and skipped. The last log line says how many files were added,
copied and skipped. If any were invalid, the GitHub workflow still pushes the good files,
then fails so we notice.

### Load new credits

```sh
pnpm update-credits
```

Checks every file in `data/source-files.csv` for new credits. It takes many hours to run
and is a work in progress. We suggest that you don't test this out yet.

**Output:** new credits are added to `data/endorsements.csv`, and each changed file's
row is updated in `data/source-files.csv`. Files that no longer exist move to
`data/removed-files.csv`. We're moving to one data file per year, so this will change
soon.

### Don't commit the data

Both scripts change your data locally. Don't commit those changes, because the GitHub
Actions workflows do that for us. To undo them:

```sh
git restore data/
```

### Preview one owner's new credits

```sh
pnpm preview-credits storyblok
```

Shows the credits we'd add for one owner, without changing `data/`. Use it to test a
change on real repos. The owner must match `owner_login` in `data/source-files.csv`,
including capital letters. These are good ones to try:

| Owner          | What it checks                                          |
| -------------- | ------------------------------------------------------- |
| `storyblok`    | One config file, in a subfolder                         |
| `ourjapanlife` | A repo with two packages, each with its own config file |
| `pyOpenSci`    | Many repos, each with its config file in the top folder |

**Output:** the new credits for each repo, also saved to
`.results/new-contributions-<owner>.csv`. If there's nothing to load for a repo, it shows
`unchanged`, `skipped` or `removed` instead.

## Run the tests

```sh
pnpm test       # runs the unit tests again each time you save; press q to stop
pnpm test run   # runs them once, like CI
```

The tests use [Vitest](https://vitest.dev) and sit next to the code they test:
`src/csv.test.ts` tests `src/csv.ts`.

## Check the data

```sh
pnpm check-data
```

Checks `data/source-files.csv` and `data/removed-files.csv` for wrong columns and config
files listed twice. It also checks that every value in `data/source-files.csv` is valid,
using the model in `src/source-file.ts`. To change what counts as valid, edit the model.

Run it after you edit either file by hand. CI runs it too, and so does the Find config
files workflow before it pushes new data.

**Output:** a list of problems, or a message that there are none. It doesn't change any
files. A row with the wrong number of columns hides other problems in the same file, so
run it again after you fix one.

```sh
pnpm check-endorsements
```

Checks the rows in `data/endorsements.csv`. The Update credits workflow runs it before it
commits.

## For maintainers

### Sign in as the import app

The workflows sign in as the all-contributors-import GitHub App. You only need to do
this if the workflows fail with a login error. An app admin can create a key in the
app's settings on GitHub, then test it with:

```sh
GITHUB_TOKEN= GITHUB_APP_ID=355864 \
  GITHUB_PRIVATE_KEY="$(cat path/to/key.pem)" pnpm find-files
```

Never commit the key, and delete it when you're done.

### Change a workflow

After changing a `uses:` line, run `gh actions-lock` to update
`.github/workflows/actions.lock`. CI fails if they don't match.
