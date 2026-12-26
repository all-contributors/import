# Development

How to set up the import, run it on your computer, and what each script outputs. For
how it works and what the data means, see the [README](README.md).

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
already know to `data/removed-files.csv`. The last log lines say how many results
were skipped and how many were copies.

### Load new credits

```sh
pnpm update-credits
```

This scripts checks every file in `data/source-files.csv` for new contributions. It takes many hours to run and is a work in progress. We suggest that you don't test this out yet.

**Output:** new credits are added to `data/endorsements.csv`, and each changed file's
row is updated in `data/source-files.csv`. Files that no longer exist move to
`data/removed-files.csv`. We are moving to a data by year structure and so this section will be rewritten in the near future.

### Don't commit the data

Both scripts change your data locally. Be sure to avoid committing
those changes as the actions will do that for us.

## Run the tests

```sh
pnpm test:run   # unit tests, also run in CI
pnpm test       # checks the rows in data/endorsements.csv
```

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
