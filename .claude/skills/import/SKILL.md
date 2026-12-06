---
name: import
description: Work in the all-contributors/import repo, which collects credits from .all-contributorsrc files across public GitHub into data/*.csv. Use when running the collector locally, changing the Update workflow, reading or analyzing data/endorsements.csv, or explaining how credits are found.
---

# all-contributors/import

Read `docs.md` at the repo root first. It explains the workflow, the CSV columns, and how credits are found. `DEVELOPMENT.md` has the step-by-step guide for running the collector locally.

## Key facts

- The repo collects credits by reading the history of `.all-contributorsrc` files in public repos. It is not connected to the bot and cannot tell bot, CLI, and hand edits apart.
- "Endorsement" in the code means a credit: one row per person + contribution type + repo.
- `creator_user_login` is whoever merged the PR, or the committer if there was no PR. It is not necessarily the person who asked for the credit.
- The collector signs in as the all-contributors-import GitHub App. Installation `39496318` is hard-coded in `index.js`.
- The README's `GITHUB_TOKEN` instructions are out of date. The code reads `GITHUB_APP_ID` and `GITHUB_PRIVATE_KEY`.

## Layout

| Path | What it is |
| ---- | ---------- |
| `bin/cli.js` | Entry point. Builds the App and calls `index.js`. |
| `index.js` | Rechecks known files, searches for new ones, and writes the CSVs. |
| `lib/get-all-commits-for-file.js` | GraphQL history for one file. Picks the creator and follows renames. |
| `lib/find-repository-file-endorsements.js` | Compares each version to the one before and builds the rows. |
| `test.js` | Data check (`pnpm test`): column count and no gaps in `seq`. |
| `scripts/notify.js` | Sends a dispatch event to every repo with the app installed. Planned for removal. |
| `.github/workflows/update.yml` | Daily run (12:00 UTC) plus `workflow_dispatch`. |
| `.github/workflows/actions.lock` | Pinned Action SHAs. Check with `gh actions-lock --verify`. |

## Running the collector locally

```sh
pnpm install
GITHUB_APP_ID=<id> \
GITHUB_PRIVATE_KEY="$(cat /path/outside/repo/import.pem)" \
GITHUB_OUTPUT=/tmp/import-output.txt \
node bin/cli.js | pnpm exec pino-pretty
```

- Always set `GITHUB_OUTPUT`. Without it the collector writes to a file named `undefined` in the repo.
- The run rewrites `data/*.csv` and deletes and recreates `.results/`. Don't commit data from a local run. Restore it with `git checkout data/`.
- Never run `scripts/notify.js` locally. It sends real events to every repo with the app installed.
- Keep the private key outside the repo, and don't print it.

## Changing workflows

- Use readable version tags in workflows. After any change to a `uses:` line, regenerate `.github/workflows/actions.lock` with `gh actions-lock`.
- `upload-artifact` and `download-artifact` must stay on matching major versions. The `update` job uploads and `handleUpdate` downloads.

## Analyzing the data

`data/endorsements.csv` has about 578k rows. Use `awk` or a streaming script, not a full read. The `created_at` field is column 11. Example, credits per year:

```sh
awk -F, 'NR>1{print substr($11,1,4)}' data/endorsements.csv | sort | uniq -c
```

The 2023 counts are inflated. Repos that moved to a new owner, such as The Turing Way, may be counted twice.
