# Development plan and history

This repo collects contribution credits from `.all-contributorsrc` files across public GitHub into .csv files in `data/`. We use it to estimate overall usage and activity of the All Contributors bot and CLI.

This file is the plan: what we're working on, what we've fixed, the decisions behind it, and where the repo might go next. To learn how the import works and how to run it, see the [README](README.md) and [DEVELOPMENT.md](DEVELOPMENT.md).

## Where things stand

As of 2026-12-27:

- **Find config files** works. It runs every Saturday and adds new config files to `data/source-files.csv`. Copies of known files go to `data/removed-files.csv` instead. After the 2026-12-26 run, there are 12,952 config files and 6,154 removed ones.
- **Update credits** is turned off in GitHub until phase 3. Credits stored in the data stop at 2024-02-05, when the workflow stopped running.
- **Subscribe** is turned off, and will be removed as a feature. It sent notifications to people who had the app installed, which is not needed.

## Current plan

We finish one workflow at a time, then move it to the [dashboard repo](https://github.com/all-contributors/dashboard). Find config files goes first (phases 1 and 2). Update credits waits until that's done.

Each step is one pull request, and updates the docs for what it changes.

| Phase | Step | What | Status |
| ----- | ---- | ---- | ------ |
| 1. Get Find config files ready to move | 1a | Clean up the code: move the search into its own script, and test a full run | Next |
| | 1b | Check the CSV files before the workflow commits them | To do |
| 2. Move Find config files to the dashboard repo | 2a | Copy the workflow and its data to the dashboard repo | To do |
| | 2b | Turn off the workflow in this repo | To do |
| 3. Get Update credits running again, then move it | 3a | Remove code we don't need | Later |
| | 3b | Let `check-new-contributions.js` use your `gh` login and check one repo | Later |
| | 3c | Read config files in subfolders from the right place | Later |
| | 3d | Fix three bugs in how Update credits saves its progress | Later |
| | 3e | Save credits to the yearly files, and delete `endorsements.csv` | Later |
| | 3f | Give the workflow its own TypeScript script, with tests | Later |
| | 3g | Load credits in small daily runs that save as they go | Later |
| | 3h | Move Update credits to the dashboard repo and turn it on | Later |
| | 3i | Remove credits that came from copied files | Later |
| 4. Improvements | 4a | Check for changes and load history faster | Later |
| | 4b | Handle the leftover cases with copied, blank and broken files, and renamed repos | Later |
| | 4c | Make the logs shorter | Later |

### Phase 1: Get Find config files ready to move

The workflow already works. This phase cleans up its code, tests it and checks its data, so that phase 2 is mostly a copy. It's done when both steps are merged and a scheduled Saturday run passes.

Before starting, check that the other maintainers agree with using TypeScript and moving to the dashboard repo.

- **1a. Clean up the code: move the search into its own script, and test a full run.** The search does the same job as before and writes to the same two CSVs.
  - **Problem:** one long function in `index.js` runs both Find config files and Update credits, so we can't test or move the search by itself. The helpers it uses in `lib/` are already small, and most have tests.
  - **Move the search** out of `index.js` into its own TypeScript script, and convert the helpers it uses and their tests.
  - **Test a full run** with made-up GitHub results: a new file is added, known and removed files are skipped, a copy goes to `removed-files.csv`, and existing rows don't change.
  - **Stop if either CSV is missing or empty.** Today the run would start a new, empty list and treat every known file as new.
  - **Handle commas in folder names.** Today a comma would split the path into two columns and break the row.
  - **Setup:** only update the test command to find `.test.ts` files too. Node runs TypeScript directly, and the dashboard repo already checks types, linting and formatting, so we don't set that up here.
- **1b. Check the CSV files before the workflow commits them.** The workflow commits straight to `main`, and nothing checks the data first. TypeScript can't help here, because it checks our code and not what's in the files. Add a script that stops the workflow if any of these fail:
  - **Existing rows are unchanged:** new rows are only added at the end.
  - **Header and columns:** the header matches `lib/constants`, and every row has the same number of columns.
  - **No repeats:** each config file (`repo_id` + `path`) is listed once, and never in both CSVs.
  - **New rows are filled in:** each has a `repo_id`, `path` and `last_file_sha`.

  Run the same script in CI for pull requests, without the first check, because cleanup pull requests change existing rows on purpose.

### Phase 2: Move Find config files to the dashboard repo

- **2a. Copy the workflow and its data to the dashboard repo.** Copy the files without their git history, which is over 100 MB because of `endorsements.csv`. Then run the workflow by hand and check the commit.
  - **Code:** the script, its helpers and tests, the data check and the workflow file. The dashboard repo's CI checks types, linting and formatting, so fix anything it finds. It doesn't run tests yet, so add that.
  - **Data:** put the two CSVs in a subfolder, such as `data/config-files/`. The dashboard repo publishes every CSV directly inside `data/` on its website.
  - **Sign-in:** add the import app's ID and private key to the dashboard repo under new names. Its `APP_ID` is for a different app. This needs admin access.
  - **License:** this repo uses ISC and the dashboard repo uses BSD-3-Clause. Keep the ISC copyright notice with the copied code.
- **2b. Turn off the workflow in this repo**, on the same day, so only one repo adds to the list. Delete its workflow file and script, and link to the new location in the README. Keep the two CSVs here as a frozen copy for testing Update credits, and delete them in 3h.

### Phase 3: Get Update credits running again, then move it

We fix the workflow here, using the frozen copy of the config file list, and move it once the credits data is in small files.

- **3a. Remove code we don't need:** the notification feature (`scripts/notify.js` and the Subscribe workflow) and code nothing uses.
- **3b. Let `check-new-contributions.js` use your `gh` login and check one repo.** This script shows the credits we'd add for one owner without changing `data/`, so it's the best way to test 3c and 3d.
  - **Problem:** it only works with the import app's private key, which needs admin access, and it can only check a whole owner.
  - **Fix:** sign in with `gh`, as `pnpm find-files` does, and accept `owner/repo` as well as an owner.
  - **Docs:** add the script to DEVELOPMENT.md once it works. It's left out for now.
- **3c. Read config files in subfolders from the right place.** Some repos keep their config file in a subfolder, such as `docs/.all-contributorsrc`. The Update credits workflow always reads `.all-contributorsrc` from the repo's top folder instead, so it records the wrong credits or misses them.
  - **Cause:** `lib/find-repository-file-endorsements.js` hard-codes the path. The bug has been there since the first version.
  - **Fix:** use the file's real path, and add a test with a file in a subfolder.
  - **Impacts:** 1,631 files in `source-files.csv` are in subfolders. We haven't loaded credits for 1,132 of them yet, so fix this before turning Update credits back on. The other 499 were loaded with the bug, so decide whether to reload them.
- **3d. Fix three bugs in how the Update credits workflow saves its progress.** After loading a config file's credits, it updates that file's row in `source-files.csv`, so the next run knows where to start.
  - **Some rows never update.** Special characters in a path, such as `+` or `(`, break the search for the file's row. The file is reloaded every run, or the run stops. Fix: match on `repo_id` and path.
  - **Credits can be lost.** The row is updated before the credits are saved, so a crash in between skips them for good. Fix: save the credits first.
  - **One bad file stops the whole run**, such as a config with an invalid username. Fix: log the error and move on to the next file.
- **3e. Save credits to the yearly files.** The Update credits workflow still writes to `data/endorsements.csv`, which is about to pass GitHub's 100 MB file limit. After that, GitHub would reject the commit.
  - **Change:** write new credits to `data/contributions/YYYY.csv`, where each file is under 10 MB.
  - **Fix the row numbers (`seq`):** new numbers come from counting rows. The yearly files have gaps, so counting would reuse old numbers.
  - **Delete `endorsements.csv`**, after checking that all its unique credits are in the yearly files. Git history keeps a copy.
- **3f. Give the workflow its own TypeScript script, with tests.** Convert what's left in `index.js`, `lib/` and `scripts/`.
  - **Add a `--repo owner/name` option**, so we can test a change on one repo in seconds or minutes. Today it always runs on everything.
  - **Test** the script, and the code that compares versions of a config file to find new credits, because it decides what we record.
- **3g. Load credits in small daily runs that save as they go.** Today, one run checks all 12,900 or so files and commits only at the end. More than 7,500 files have never been loaded, so the first run would hit GitHub's 6-hour limit and lose everything. Instead, each run should:
  - **Load a limited number of files:** first those never loaded, then those we haven't checked for the longest time. This needs a new `last_checked_at` column.
  - **Commit every few hundred files**, so a failed run loses only its latest batch.
  - **Stop after a set time**, such as 60 minutes, and commit what's done, so a slow batch can't run for hours.
  - **Run daily.** We should catch up in about a week.
- **3h. Move Update credits to the dashboard repo and turn it on.** Copy it over with the yearly files, and use the live config file list there. Update the check from 1b, because Update credits changes existing rows. Run it by hand with a few files and check the commit, then turn on the schedule.
- **3i. Remove credits that came from copied config files**, so they aren't counted twice. Do this only after every original file is loaded, about a week after 3h. Otherwise we'd lose credits that so far we've only loaded from a copy.

### Phase 4: Improvements

These can wait until Update credits is running again.

- **4a. Check for changes and load history faster.**
  - **Checking:** today we make one request per file to see whether it changed. Check about 100 files per request instead.
  - **Loading:** today we make one request for every past version of a config file. Fetch about 50 versions per request instead.
- **4b. Handle the leftover cases with copied, blank and broken files, and renamed repos.**
  - **A copy is edited later:** it has become its own project, so move it back to `source-files.csv` and start tracking it.
  - **An original is removed:** one of its copies should take its place.
  - **Blank and broken config files:** decide what to do with them.
  - **Renamed repos:** 6 still have their old names in `source-files.csv`. Update them.
- **4c. Make the logs shorter.** Print one summary per run instead of a line for each file.

### Later

- **Rename "endorsement" to "contribution" in the code**, to match the docs.
- **Turn on Renovate auto-merge**, once CI checks more.
- **Label each credit by how it was added** (`app`, `cli` or `manual`), from the commit message and PR branch, which each tool writes differently.
- **Decide whether to keep `release.yml`.** It runs `semantic-release`, but the package is private.
- **Record who asked for a credit.** Today "creator" is whoever merged the PR or made the commit, not the person who asked the bot.

## Why we're moving to the dashboard repo

All Contributors usage data is collected in two repos, which happened by accident:

- **This repo (`import`)** collects credits from `.all-contributorsrc` files.
- **[`dashboard`](https://github.com/all-contributors/dashboard)** collects usage of the All Contributors app (installations, repositories, stars, and the pull requests the bot opens) and publishes it on GitHub Pages.

In one repo, one dashboard could show both app usage and credits, and we'd maintain one set of tooling. We still need to decide the name of the merged repo.

## History: how this workflow evolved (only read if interested :)

Gregor Martynus ([@gr2m](https://github.com/gr2m)) built the collector in 2023. Once a day it signed in as the all-contributors-import GitHub App, read the history of every known `.all-contributorsrc` file, and wrote one row per credit to `data/endorsements.csv`.

The original setup was one daily GitHub Actions workflow (`update.yml`, 12:00 UTC) that:

1. Found config files with GitHub code search, plus the files already listed in `data/source-files.csv`.
2. Read each file's commit history over GraphQL, with the PR and author for each commit.
3. Compared each version of the file to the one before, and wrote one row per new credit, numbered by `seq`.
4. Committed the data as `all-contributors-import[bot]`.
5. Ran `scripts/notify.js`, which sent an event with the new `seq` range to every repo with the app installed, so other projects could subscribe to new credits. `subscribe.yml` was an example for those projects: it opened an issue listing the new credits.

A few things worked differently from today:

- The collector could only sign in as the GitHub App, so running it locally needed the app's private key.
- When a config file couldn't be found, its row was deleted from `source-files.csv`, with no record of why.
- Changed files were spotted by comparing the file's etag with `last_file_sha`. Now we compare the blob SHA.

> [!NOTE]
> The README described the data as "endorsements" and listed OpenSauced as a sponsor. The last successful run was on 2024-02-05. Later runs failed during job setup because of outdated Action versions. We revived the repo in December 2026, starting with [#47].

### What we've fixed since December 2026

The data is useful, but the workflows had problems. What's left to fix is in the current plan above.

| Problem | Fix | Result | PR |
| ------- | --- | ------ | -- |
| **The daily run stopped on 2024-02-05** | Split the workflow into Find config files and Update credits | Find config files has run on schedule since December 2026. Update credits is paused until phase 3. | [#57] |
| **We missed more than half of the config files**, because GitHub code search returns at most 1,000 results | Split the search by file size, so each query returns fewer than 1,000 | Known files went from about 7,400 to about 19,000. Many turned out to be copies. | [#57] |
| **Copies were listed as separate projects.** Templates, course repos, forks and vendored folders copy another project's file. | Save each file's content hash (blob SHA), and move files with the same hash as another to `removed-files.csv` | 5,663 copies of 1,608 originals moved, and 12,943 files left. Another 132 groups of identical files are blank or broken, so they stay. | [#66], [#68] |
| **Files from deleted or blocked repos stayed on the list** | Move them to `removed-files.csv` with a reason, and keep their credits | 470 moved: 453 deleted, 15 file removed, 2 blocked | [#66] |
| **Removed files were added back**, because the search only checked `source-files.csv` | Skip anything already in `removed-files.csv` | Removed files stay removed | [#67] |
| **Repos that moved or were renamed were counted twice.** For example, The Turing Way was under both `alan-turing-institute` and `the-turing-way`. | Match repos by `repo_id`, which doesn't change, instead of by name | 21,235 repeat rows removed | [#53], [#54] |
| **The same credit was recorded again when a file changed.** The data showed about 341,000 credits for 2023, but only 46,000 to 50,000 a year from 2020 to 2022. | Keep only the first credit per repo, contributor and contribution type | 556,640 rows became 211,627 | [#55], [#56] |
| **The search ran three times a week**, but new files only get credits in the weekly credits run | Run it once a week, on Saturday, and log one count instead of a line per known file | Fewer runs and shorter logs | [#69] |
| **Removing a file could lose its row**, because the row was deleted before we looked up why the file was gone | Look up the reason first | Rows are no longer lost | [#66] |
| **A local run wrote a file named `undefined`** when `GITHUB_OUTPUT` wasn't set | Use a temp file by default | No stray file in the repo | [#57] |

### Other maintenance since December 2026

- Updated and pinned the GitHub Actions, and added docs and a Claude skill ([#47], [#48]).
- Moved from npm to pnpm, and the workflows to Node 26 ([#50]).
- Turned on Renovate, with auto-merge off until CI tests more ([#51]).
- Split the credits into yearly files, `data/contributions/YYYY.csv` ([#53]).
- CI runs the unit tests ([#68]).

### Why there are two data repos

App usage used to be collected by the `stats.yml` workflow in the [app repo](https://github.com/all-contributors/app). That workflow ran for hours, and its upload to Logflare was failing, so the data was never saved anywhere. We moved stats collection into a new `dashboard` repo and rewrote the workflow, which cut it from hours to 30 minutes.

We only found the import repo after that work was done. The name `import` didn't suggest data collection, so it was missed.

## Decisions made

For how the copy check works, see [How we spot duplicate config files](README.md#how-we-spot-duplicate-config-files).

### How we pick the original in a group of copies

In this order:

1. **A file at the repo root.** A project's own config is at its root; a repo that bundles or archives the project has it in a subfolder.
2. **Most stars.** Real projects have them; dotfiles and clones usually don't. "Oldest" alone fails when a project recreates its repo or moves the file, because then a clone looks older.
3. **The `repo_id` GitHub has now**, for a name with two `repo_id`s (a repo deleted and recreated, such as `kentcdodds/react-hooks`).
4. **Oldest first commit of the file**, then oldest repo.

### What we keep when a file is removed

- Its row moves to `removed-files.csv` and is never deleted, because a copy may later become a real project.
- Credits from deleted repos stay.

### Known limits

- Private repos aren't counted, and code search only finds files GitHub has indexed, so some public repos are missed.
- A copy that has already been edited has a different SHA, so it isn't caught.
- Monorepos (such as `codsen/codsen`, 71 files) aren't affected: each package's file differs.
- In about 9 groups, the root-level rule picks a 0-star repo over a real monorepo, such as `t6engineering/ohif-core` over `OHIF/Viewers/platform/core`. It's right for vendored libraries, such as `luc-github/ESP32SSDP`. To be decided in 4b.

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
