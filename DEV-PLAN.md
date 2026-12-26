# Development plan and history

This repo collects contribution credits from `.all-contributorsrc` files across public GitHub into CSV files in `data/`. We use it to estimate overall usage and activity of the All Contributors bot and CLI.

This file is the plan: what we're working on, what we've fixed, the decisions behind it, and where the repo might go next. To learn how the import works and how to run it, see the [README](README.md) and [DEVELOPMENT.md](DEVELOPMENT.md).

## Where things stand

As of 2026-12-26:

- **Find config files** runs every Saturday and adds new config files to `data/source-files.csv`. Copies of known files go to `data/removed-files.csv` instead.
- **Update credits** is turned off in GitHub until the collector is fixed (phase 1) and writes the yearly files (phase 2). Credits in the data stop at 2024-02-05.
- **Subscribe** is turned off, and will be removed with the update notification feature.

## Current plan

Each step is one pull request. Phases 1 and 2 are critical: phase 1 stops bugs that damage the data, and phase 2 gets the credits run working again.

| Phase | Step | What | Status |
| ----- | ---- | ---- | ------ |
| 1. Stop the damage | 1a | Check Find's run, and check the data before Find commits | Next |
| | 1b | Fix the credits run reading every file from the repo root | To do |
| | 1c | Fix row updates: the regex, the write order, one error stops the run | To do |
| 2. Credits run works again | 2a | Remove notify, delete dead code, type-check with `tsc --checkJs` | To do |
| | 2b | One CSV module for every read and write | To do |
| | 2c | Data stores, and the collector writes the yearly files | To do |
| | 2d | Split Find and Update credits into two entry points, with tests | To do |
| | 2e | Batched runs: N files per run, saved as it goes, run daily | To do |
| | 2f | Turn Update credits back on, then load the originals' credits and remove the copies' | To do |
| 3. Cleanup | 3a | Faster history loading, and tests for the credits logic | To do |
| | 3b | Copies follow-ups: bring back copies that change, invalid and blank files | To do |
| | 3c | Logging summary, and docs | To do |

### Phase 1: Stop the damage

- **1a. Check the data before Find commits.** Find is the only workflow running, and it commits to main with no check. A data check (header, column counts, each file listed once, no file in both CSVs, each file under 50 MB) makes a bad run fail instead of committing.
- **1b. Files in subfolders are read from the repo root.** `lib/find-repository-file-endorsements.js` hard-codes the path `.all-contributorsrc` when it reads each version of a file. 1,631 files in `source-files.csv` are in subfolders; 1,132 of them have never been loaded and would be loaded wrong. This bug has been there since the first version.
- **1c. Row updates can miss, skip credits, or stop the run.**
  - Rows in `source-files.csv` are found with a regex built from the path, without escaping. A `+` in a path makes the update silently miss, so that file is reloaded every run; an unbalanced `(` or `[` stops the run.
  - The file's row is updated before its credits are saved, so a crash in between skips those credits.
  - One error, such as a bad login in a config file (logins are pasted into the GraphQL query), stops the whole run.

### Phase 2: Credits run works again

- **2a. Clean up first.** Remove the update notification feature (`scripts/notify.js`, the Subscribe workflow), delete dead code, and add `tsc --checkJs` to CI as a safety net for the refactor.
- **2b. One CSV module.** Every reader splits rows on commas in its own way (8 places), and paths can contain commas. One module, with quoting only where needed, keeps every current row byte-for-byte the same.
- **2c. Yearly files.** `data/endorsements.csv` is 99.96 MiB, right at GitHub's 100 MiB limit for a file, so the next credits run would fail to push. The collector moves to `data/contributions/YYYY.csv` (each under 10 MB), and `endorsements.csv` is deleted from main (git history keeps it). The `seq` numbering is fixed at the same time: it's the row count today, and the yearly files have gaps.
- **2d. Two entry points.** `index.js` does both runs in one ~500-line function with no tests. Split it into a Find run and an Update credits run that share the data code, with tests.
- **2e. Batched runs.** Today the credits run checks all ~12,900 files one request at a time, loads every changed file, and saves only at the end. 7,506 files have never been loaded, so the first run would take more than 6 hours and save nothing. Instead:
  - one batched GraphQL check finds which files changed (about 130 requests for every file)
  - each run loads up to N files, never-loaded first, then the files that have gone longest without a check (a new `last_checked_at` column)
  - it saves and commits every few hundred files, so a failed run only loses its last batch
  - it runs daily, so the backlog clears in about a week of short runs
- **2f. Turn it back on.** Run it by hand first, then on schedule. Once every original has been loaded, remove the copies' credits.

### Phase 3: Cleanup

- **3a.** Load file versions in batches instead of one request per commit, and test the logic that turns file versions into credits.
- **3b.** Copies follow-ups: a copy that's edited later should come back to `source-files.csv`; when an original is removed, one of its copies should take its place; and decide what to do with invalid and blank config files.
- **3c.** One summary per run instead of a log line per file, and update the docs.

### Later

These depend on decisions or other maintainers:

- **Rename "endorsement" to "contribution" in the code**, to match the docs.
- **Move to TypeScript.** Node 22 and newer runs `.ts` files directly, so there would be no build step. Needs the maintainers' agreement.
- **Lint and format like the cli and contribution-types repos**, then turn on Renovate auto-merge.
- **Label each credit by how it was added** (`app`, `cli` or `manual`), from the commit message and PR branch, which each tool writes differently.
- **Record who asked for a credit.** Today "creator" is whoever merged the PR or made the commit, not the person who asked the bot.

## Proposal: move import into the dashboard repo

All Contributors usage data is collected in two repositories today:

- **This repo (`import`)** collects credits from `.all-contributorsrc` files: which repositories use All Contributors and which contributions they record.
- **[`dashboard`](https://github.com/all-contributors/dashboard)** collects usage of the All Contributors app (installations, repositories, stars, and the pull requests the bot opens) and publishes it as a dashboard on GitHub Pages.

These two repos happened by accident rather than being designed to work together. App usage used to be collected by the `stats.yml` workflow in the [app repo](https://github.com/all-contributors/app). That workflow ran for hours, and its upload to Logflare was failing, so the data was never saved anywhere. We moved stats collection into a new `dashboard` repo and rewrote the workflow to be much more efficient (hours went to 30 minutes).

The import repo was found after that work was done. The name `import` didn't suggest data collection, so it was missed.

The dashboard repo already has its tooling in place, which is why we might prefer moving in that direction. Before adding tooling to import, it might make more sense to:

1. Rewrite import in TypeScript.
2. Move it over to the dashboard repo, which could get a different name.

The license here is ISC, and the dashboard repo is BSD-3-Clause. Both are permissive, so merging the two repos should be fine, but the merged repo needs to pick one license.

Do this after the data structure is settled here (phase 2), so large files don't bloat the dashboard repo's git history. The dashboard would then show both app usage and the credits data collected here.

## History: how this workflow evolved

Gregor Martynus ([@gr2m](https://github.com/gr2m)) built the collector in 2023. Once a day it signed in as the all-contributors-import GitHub App, read the history of every known `.all-contributorsrc` file, and wrote one row per credit to `data/endorsements.csv`.

The original setup was one daily GitHub Actions workflow (`update.yml`, 12:00 UTC) that:

1. Found config files with GitHub code search, plus the files already listed in `data/source-files.csv`.
2. Read each file's commit history over GraphQL, with the PR and author for each commit.
3. Compared each version of the file to the one before, and wrote one row per new credit, numbered by `seq`.
4. Committed the data as `all-contributors-import[bot]`.
5. Ran `scripts/notify.js`, which sent an event with the new `seq` range to every repo with the app installed, so other projects could subscribe to new credits.

> [!NOTE]
> The README described the data as "endorsements" and listed OpenSauced as a sponsor. The last successful run was on 2024-02-05, and we revived the repo in December 2026.

The data is useful, but the workflows had problems. Here's what we found and what we've fixed.

### Finding config files (search)

- **(Fixed)** **GitHub code search returns at most 1,000 results**, so we knew about 7,400 config files out of more than 15,000.
  - Fix: split the search by file size, so each query returns fewer than 1,000 ([#57]).
  - **Result:** known files went from about 7,400 to about 19,000. Many of them turned out to be copies (below).
- **(Fixed)** **Copies of config files were listed as separate projects.** Templates, course repos, forks and vendored folders copy another project's file.
  - Fix: save each file's content hash (blob SHA) ([#66]). Identical files have the same hash, so they're grouped: one original plus its copies. Copies move to `data/removed-files.csv` as `duplicate` ([#68]).
  - **Result:** 5,663 copies of 1,608 originals moved; 12,943 files left in `source-files.csv`. Another 132 groups of identical files aren't real configs (blank templates or invalid JSON), so they stay.
  - Find now sends a new copy straight to `removed-files.csv` ([#68]).
- **(Fixed)** **Files from deleted or blocked repos stayed on the list.**
  - Fix: move them to `data/removed-files.csv` with a reason (`deleted`, `blocked` or `file-removed`); their credits stay ([#66]).
  - **Result:** 470 moved: 453 deleted, 15 file removed, 2 blocked.
- **(Fixed)** **Find re-added removed files**, because it only checked `source-files.csv`.
  - Fix: skip anything already in `removed-files.csv` ([#67]).
- **(Fixed)** **Find ran three times a week**, but new files only get credits in the weekly credits run.
  - Fix: run once a week, on Saturday, and log one count instead of a line per known file ([#69]).

### Bugs that inflated the counts

- **(Fixed)** **Repos that moved to a new owner or were renamed were counted twice** (21,235 rows).
  - Fix: match repos by `repo_id`, which doesn't change, instead of by name ([#53], [#54]).
  - **Result:** 21,235 repeat rows removed.
- **(Fixed)** **The same credit was recorded again every time a file changed**, especially in 2023 (556,640 rows).
  - Fix: keep only the first credit per repo, contributor and contribution type, in the data and in the collector ([#55], [#56]).
  - **Result:** 556,640 rows became 211,627.

### Other bugs

- **(Fixed)** **Without `GITHUB_OUTPUT` set, a local run wrote a file named `undefined`** in the repo. It now defaults to a temp file ([#57]).
- **(Fixed)** **Removing a file could lose its row**: the row was deleted before looking up why the file was gone. It now looks up the reason first ([#66]).
- **(Planned, 1b)** The path `.all-contributorsrc` is hard-coded when reading a file's history.
- **(Planned, 1c)** A `+` in a file path breaks the row update.
- **(Planned)** 6 renamed repos still have their old names in `source-files.csv`.

### Running the workflow

- **(Fixed)** **The daily run stopped on 2024-02-05.**
  - Fix: split the workflow into Find config files and Update credits ([#57]).
  - **Result:** Find has run on schedule since December 2026. Update credits is paused until phase 2; the credits since February 2024 haven't been loaded yet.
- **(Planned, 2a)** **Each run notified every repo with the app installed** (`scripts/notify.js`).
- **(Planned, 2c)** **The collector still writes `data/endorsements.csv`**, not the yearly files.

## Decisions made

### How copies are found

- A file's blob SHA identifies copies: two files with the same SHA are byte-for-byte identical.
- In each group of identical files, the original is picked in this order:
  1. A file at the repo root. A project's own config is at its root; a repo that bundles or archives the project has it in a subfolder.
  2. Most stars. Real projects have them; dotfiles and clones usually don't. "Oldest" alone fails when a project recreates its repo or moves the file, because then a clone looks older.
  3. The repo_id GitHub has now, for a name with two repo_ids (a repo deleted and recreated, such as `kentcdodds/react-hooks`).
  4. Oldest first commit of the file, then oldest repo.
- Groups whose file isn't a real config (invalid JSON, no `projectName`, or an empty `contributors` list) aren't treated as copies: many unrelated repos start from the same blank template.
- Find sends a new copy straight to `removed-files.csv`, unless the matching file is in the same repo (a moved file or a recreated repo).

### How removed files are kept

- Removed files (copies and files from deleted repos) are logged in `removed-files.csv` with a `removed_reason`, never deleted. A copy may later become a real project. For copies, `duplicate_of` is the original's `repo_id/path`.
- Credits from deleted repos stay.
- An empty `last_commit_sha` means the file's history has never been loaded.

### Known limits

- A copy that has already been edited has a different SHA, so it isn't caught.
- Monorepos (such as `codsen/codsen`, 71 files) aren't affected: each package's file differs.
- In about 9 groups, the root-level rule picks a 0-star repo over a real monorepo, such as `t6engineering/ohif-core` over `OHIF/Viewers/platform/core`. It's right for vendored libraries, such as `luc-github/ESP32SSDP`. To be decided in 3b.

## Other maintenance since December 2026

- Updated and pinned the GitHub Actions, and added docs and a Claude skill ([#47], [#48]).
- Moved from npm to pnpm, and the workflows to Node 26 ([#50]).
- Turned on Renovate, with auto-merge off until CI tests more ([#51]).
- Split the credits into yearly files, `data/contributions/YYYY.csv` ([#53]).
- CI runs the unit tests ([#68]).

[#47]: https://github.com/all-contributors/import/pull/47
[#48]: https://github.com/all-contributors/import/pull/48
[#50]: https://github.com/all-contributors/import/pull/50
[#51]: https://github.com/all-contributors/import/pull/51
[#53]: https://github.com/all-contributors/import/pull/53
[#54]: https://github.com/all-contributors/import/pull/54
[#55]: https://github.com/all-contributors/import/pull/55
[#56]: https://github.com/all-contributors/import/pull/56
[#57]: https://github.com/all-contributors/import/pull/57
[#66]: https://github.com/all-contributors/import/pull/66
[#67]: https://github.com/all-contributors/import/pull/67
[#68]: https://github.com/all-contributors/import/pull/68
[#69]: https://github.com/all-contributors/import/pull/69
