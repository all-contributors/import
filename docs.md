# How the import workflow works today

This guide will help you run the workflows that collect data around all contributor adoption in GitHub.

This describes the `main` branch as of December 2026.

* The data was last updated on 2024-02-05.
* Runs since then fail during job setup because of outdated Action versions, which [PR #47](https://github.com/all-contributors/import/pull/47) fixes.

## What it does

The import repo collects "credits" which are contribution types added to the `.all-contributorsrc` files in public GitHub repositories. It stores this data as a CSV file in `data/`.

The current workflow is not connected to the all-contributors bot/app. It never sees bot comments or webhooks. It reads `.all-contributorsrc` files commit history and records every contribution type that was added to them regardless of whether it was added manually, using the bot or the cli.

> ![NOTE]:
> We can detect whether the bot made the contribution update using the commit author. This will be a feature we will add to this workflow.

## The data

Currently the data are quite large in this repo and surpass GitHub's 100mb file size. They are organized this way:

| File | One row is |
| ---- | ---------- |
| `data/endorsements.csv` | One credit: one person given one contribution type in one repo |
| `data/source-files.csv` | One `.all-contributorsrc` file the collector knows about, and the last version of it that was read |

"Endorsement" is the code's name for a contribution type. For instance, a bot request such as `@all-contributors please add @jane for code, doc` adds two rows: jane + code, and jane + doc.

### `endorsements.csv` columns

| Column | Meaning |
| ------ | ------- |
| `seq` | Row number. Increases by one for each new row. |
| `owner_id`, `owner_login` | Repo owner |
| `repo_id`, `repo_name` | Repo |
| `creator_user_id`, `creator_user_login` | Whoever merged the PR that added the credit. If there was no PR, the committer, or else the commit author. This is not necessarily the person who asked for the credit. |
| `recipient_user_id`, `recipient_user_login` | The person credited |
| `type` | Contribution type, lowercased |
| `created_at` | PR merge time, or commit time if there was no PR |
| `source_context_url` | PR URL, or commit URL if there was no PR |

### `source-files.csv` columns

| Column | Meaning |
| ------ | ------- |
| `owner_id`, `owner_login` | Repo owner |
| `repo_id`, `repo_name` | Repo |
| `path` | Path of the file in the repo, usually `.all-contributorsrc` |
| `last_commit_sha` | The newest commit to the file when the collector first found it. It is not updated on later runs. |
| `last_updated_at` | Date of the newest commit the collector has read. On the next run it reads only commits after this date. This is the `since` date in the logs. |
| `last_file_sha` | Git hash of the file's contents when it was last read. If the file's current hash matches, the collector skips it. |

A row is updated only when a run finds new credits in that file.

When a file can't be found, the collector deletes its row. That happens when a repo is deleted, renamed, or made private, or when the file is removed. No record of the removal is kept.

## The daily workflow: `.github/workflows/update.yml`

It runs every day at 12:00 UTC, and you can also start it by hand (`workflow_dispatch`).

### Job 1: `update`

1. Run the repo's setup action (`.github/actions/setup`). It checks out the repo, installs pnpm and Node, and runs `pnpm install`.
2. Run `node bin/cli.js`, the collector, using the app ID (`vars.ALL_CONTRIBUTORS_IMPORT_APP_ID`) and private key (`secrets.ALL_CONTRIBUTORS_IMPORT_APP_PRIVATE_KEY`).
3. If the collector found new credits, upload `endorsements.csv` and `source-files.csv` as artifacts.

The collector reports results through `GITHUB_OUTPUT`: `hasUpdate=1`, `startSeq`, and `endSeq`. If nothing changed, it writes nothing and job 2 is skipped.

### Job 2: `handleUpdate`

Runs only when `hasUpdate` is set.

1. Create an app token and check out the repo with it, so the commit can be pushed.
2. Run the setup action with `skip-checkout: true`, so it keeps the checkout from step 1, which can push.
3. Delete `data/*` and replace it with the two CSV artifacts from job 1.
4. Run `pnpm test` (`test.js`). It checks that every row has the right number of columns and that `seq` has no gaps. If either check fails, the job stops before committing.
5. Commit `data/*.csv` as `all-contributors-import[bot]` with the message `data: update`.
6. Run `scripts/notify.js` (see [Notify](#notify) below).

## The collector: `bin/cli.js` → `index.js`

### Authentication

`bin/cli.js` creates an Octokit `App` from `GITHUB_APP_ID` and `GITHUB_PRIVATE_KEY`. `index.js` then gets a token for installation `39496318`, which is hard-coded in `index.js`. The token is used only to read public repos and to get a higher rate limit.

The README says to use `GITHUB_TOKEN`, but that is out of date. The code reads only the two app variables.

### Steps

1. **Load what is already known.** Read both CSV files. The next `seq` continues from the last row.
2. **Recheck known files.** For each row in `source-files.csv`:
   - Send `HEAD /repos/{owner}/{repo}/contents/{path}`.
   - If the file is gone (404), remove its row.
   - If the file's etag matches `last_file_sha`, skip it.
   - Otherwise load the commits made since `last_updated_at` and add any new credits.
3. **Search for new files.** Page through `GET /search/code` for `.all-contributorsrc` files, skipping files already known. For each new file, load its full history and add its credits.
4. **Write outputs.** If any rows were added, write `hasUpdate`, `startSeq`, and `endSeq` to `GITHUB_OUTPUT`.

### How credits are found in one file: `lib/find-repository-file-endorsements.js`

1. **Get the history** (`lib/get-all-commits-for-file.js`). A GraphQL query lists commits on the default branch that touched the file.
   - If a commit belongs to a PR merged into the default branch, the PR's merge commit and merge time are used instead. This keeps credits from PR branches that never landed out of the data.
   - If the file was renamed, the history under the old path is loaded too.
2. **Pick the creator.** Use the PR's `mergedBy`. If there is no PR, use the committer, or else the author. Commits with no linked GitHub user are skipped.
3. **Read every version.** Download the file at each commit from `raw.githubusercontent.com` and reduce it to `{ login: [types] }`, all lowercase. Versions with invalid JSON are skipped.
4. **Compare each version to the one before it.** Anything added becomes a credit: a new person, or a new type for an existing person. Removals are ignored.
5. **Look up user IDs.** Convert each login to a GitHub user ID. Credits for accounts that no longer exist are dropped.
6. **Build rows.** One row per person + type, skipping rows already in the CSV.

Debug JSON for each file is written to `.results/`. The folder is deleted at the start of every run.

## Running the collector locally

See [DEVELOPMENT.md](DEVELOPMENT.md).

## Notify

`scripts/notify.js` signs in as the app and lists every repo where the app is installed. It sends each one a `repository_dispatch` event `all-contributors-import:update` with `{ startSeq, endSeq }`. Only the row numbers are sent, because dispatch payloads are limited in size.

`.github/workflows/subscribe.yml` is an example workflow for a subscribing repo. On the event, it downloads `endorsements.csv` from the old `gr2m/all-contributors-import` URL, keeps rows from `startSeq` on, and opens an issue listing them.

We plan to remove notify and the subscribe example. The goal of this repo is the data, and anyone can read `data/endorsements.csv` directly.

## Other workflows

- `release.yml`: runs `npx semantic-release`. We have not yet decided whether to keep it.

## Known limits

- Bot, CLI, and hand edits can't be told apart. Telling them apart would need new data, such as the PR author.
- Private repos are not counted.
- Code search only finds files GitHub has indexed, so some repos are missed.
- When a repo moves to a new owner, its history may be counted twice. For example, The Turing Way appears under both `alan-turing-institute` and `the-turing-way`.
- Credits per year: about 46,000 to 50,000 a year from 2020 to 2022. The 2023 count is about 341,000, probably inflated by bulk adds and double counting.
