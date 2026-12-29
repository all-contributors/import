---
name: import
description: Work in the all-contributors/import repo, which collects credits from .all-contributorsrc files across public GitHub into data/*.csv. Use when running the collector locally, changing the Find config files or Update credits workflows, reading or analyzing data/contributions/*.csv, or explaining how credits are found.
---

# all-contributors/import

Read these at the repo root first:

- `README.md`: what the repo is, how the import works, and the CSV columns.
- `DEVELOPMENT.md`: how to set up, run and test the import, and what each script outputs.
- `DEV-PLAN.md`: what's next, known bugs, decisions, and the project's history.

## Key facts

- The repo collects credits by reading the history of `.all-contributorsrc` files in public repos. It is not connected to the bot and cannot tell bot, CLI, and hand edits apart.
- "Endorsement" in the code means a credit: one row per person + contribution type + repo.
- `creator_user_login` is whoever merged the PR, or the committer if there was no PR. It is not necessarily the person who asked for the credit.
- Locally, the collector signs in with your `gh` login, or `GITHUB_TOKEN` if set. The workflows sign in as the all-contributors-import GitHub App with `GITHUB_APP_ID` and `GITHUB_PRIVATE_KEY`. Installation `39496318` is hard-coded in `src/sign-in.ts`.
- The Update credits workflow is turned off in GitHub for now. See `DEV-PLAN.md`.

## Layout

| Path | What it is |
| ---- | ---------- |
| `scripts/find-config-files.ts` | Entry point for the Find config files workflow. Signs in and calls `src/find-config-files.ts`. |
| `src/find-config-files.ts` | Searches for new config files and adds them, and copies of known files, to the end of the CSVs. |
| `src/search-source-files.ts` | Code search, split by file size to get past the 1,000-result limit. |
| `src/find-duplicate-of.ts` | Spots new files that are copies of a known file. |
| `src/source-file.ts` | The `SourceFile` type and its Zod model, `sourceFileModel`: what a valid row of `source-files.csv` looks like. Find config files skips search results that don't fit it, then the workflow fails after it pushes the good ones. In this code, blank values are `null` and IDs are strings. Update credits doesn't use it. |
| `src/csv.ts` | Reads and writes CSV rows, for Find config files. Stops if a CSV is missing or empty. |
| `src/check-data.ts` | Checks `source-files.csv` and `removed-files.csv` for wrong columns and repeats, and each `source-files.csv` row against `sourceFileModel` (`pnpm check-data`). Runs in CI and before both workflows push. |
| `src/sign-in.ts` | Signs in to GitHub, for both workflows. |
| `bin/cli.js` | Entry point for the Update credits workflow. Signs in and calls `index.js`. |
| `index.js` | Rechecks known files, and saves their new credits. |
| `src/check-file.ts` | Checks one known file: `unchanged`, `skipped`, `removed`, or `changed` with its new credits. Never writes to `data/`. Used by `index.js` and `pnpm preview-credits`. |
| `src/get-all-commits-for-file.js` | GraphQL history for one file. Picks the creator and follows renames. |
| `src/find-repository-file-endorsements.js` | Compares each version to the one before and builds the rows. |
| `src/*.test.{js,ts}` | Unit tests, run with Vitest (`pnpm test run`). `src/find-config-files.test.ts` tests a full run with made-up GitHub results. |
| `src/contributions.ts` | Reads the yearly files in `data/contributions/`, and adds new credits to them. Used by `index.js`. |
| `src/check-contributions.ts` | Checks the yearly files in `data/contributions/` for repeated row numbers, repeated credits, and credits in the wrong year's file (`pnpm check-contributions`). Update credits runs it before it pushes. |
| `.github/workflows/find-config-files.yml` | Finds new config files. Saturdays, plus `workflow_dispatch`. |
| `.github/workflows/update-credits.yml` | Loads new credits. Turned off in GitHub for now. |
| `.github/workflows/actions.lock` | Pinned Action SHAs. Check with `gh actions-lock --verify`. |

## Running the collector locally

```sh
pnpm install
pnpm find-files       # search for new config files
pnpm update-credits   # check every known file; takes hours
```

- Both change `data/*.csv`, and `pnpm update-credits` also deletes and recreates `.results/`. Don't commit data from a local run. Undo it with `git restore data/` and `git clean -f data/contributions/`.
- To test a change on one owner's repos, run `pnpm preview-credits <owner>`. It signs in with your `gh` login.
- Keep the private key outside the repo, and don't print it.

## Changing code

- The code Find config files uses is TypeScript, and Update credits is still JavaScript. Write new code in TypeScript, and import files with their real extension (`.ts` or `.js`). Node runs TypeScript directly, so there's no build step.
- This repo has no type check, lint or formatter. Format `.ts` files like the dashboard repo, because this code is moving there. See `DEV-PLAN.md`.

## Changing workflows

- Use readable version tags in workflows. After any change to a `uses:` line, regenerate `.github/workflows/actions.lock` with `gh actions-lock`.
- `upload-artifact` and `download-artifact` must stay on matching major versions. The `update` job uploads and `handleUpdate` downloads.

## Analyzing the data

Use the yearly files in `data/contributions/`, about 212k rows in total. `data/endorsements.csv` is the older file, about 578k rows, and includes repeat credits that inflate the counts. Use `awk` or a streaming script, not a full read. The `created_at` field is column 11. Example, credits per year:

```sh
awk -F, 'FNR>1{print substr($11,1,4)}' data/contributions/*.csv | sort | uniq -c
```
