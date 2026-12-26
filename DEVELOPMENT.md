# Development

This guide is for anyone who wants to run, test or change the import. For what
the data means, see the [README](README.md#the-data). For what we're working on
and why, see [DEV-PLAN.md](DEV-PLAN.md).

- [Set up](#set-up)
- [Run the import locally](#run-the-import-locally)
- [Run the tests](#run-the-tests)
- [Sign in another way](#sign-in-another-way)
- [Check one owner's repositories without changing the data](#check-one-owners-repositories-without-changing-the-data)
- [How the import works](#how-the-import-works)
- [Change a workflow](#change-a-workflow)

## Set up

You need:

- **Node.js** 22.22.0 or newer. The version we develop on is in `.nvmrc`. With
  nvm, run `nvm use`.
- **pnpm** 12. Run `corepack enable` once, and the version pinned in
  `package.json` is used automatically.
- **The [GitHub CLI](https://cli.github.com/)**, signed in. The import uses your
  `gh` login to call the GitHub API.

From the root of this repo:

```sh
gh auth login   # once, if you aren't signed in
pnpm install
```

## Run the import locally

A local run doesn't push anything or notify anyone, but it does change the CSV
files in your copy of `data/`. Start with no uncommitted changes in `data/`, so
you can undo the run safely.

```sh
pnpm find-files       # what the Find config files workflow runs
pnpm update-credits   # what the Update credits workflow runs
```

- **`pnpm find-files`** searches GitHub for new config files. GitHub allows about
  10 code searches a minute, so it pauses and retries when it hits that limit.
  Expect it to take a while.
- **`pnpm update-credits`** checks every file in `data/source-files.csv` and
  loads new credits, so it takes hours. We suggest you do NOT try to run this workflow as is right now. To test a change on a few repositories
  first, see
  [Check one owner's repositories](#check-one-owners-repositories-without-changing-the-data).

You can stop either one with `Ctrl+C`.

### Check the results and clean up

See what changed, then undo it. Don't commit data from a local run: the
workflows commit data themselves.

```sh
git diff --stat data/
git restore data/
```

The import also writes two things outside `data/`:

- **`.results/`** holds debug files for each config file. Git ignores it, and
  every run deletes it and starts again, so don't keep anything there.
- **`import-output.txt`**, in your system's temp folder, holds the outputs a
  workflow run would pass to its next step: `hasUpdate`, and `startSeq` and
  `endSeq` when there are new credits. Each run adds to the end of this file.
  To write it somewhere else, set `GITHUB_OUTPUT`.

### Save the logs

The import writes its logs as raw JSON, one line per event:

```json
{"level":30,"msg":"search range","total":15168}
```

The pnpm scripts pipe this through
[pino-pretty](https://github.com/pinojs/pino-pretty), which makes it readable.
The raw JSON isn't saved anywhere. To save it while you watch the readable
version, run the script without pnpm (Linux or macOS):

```sh
node bin/cli.js --search-only | tee /tmp/import.jsonl | pnpm exec pino-pretty
```

## Run the tests

```sh
pnpm test:run   # unit tests, also run in CI
pnpm test       # checks the rows in data/endorsements.csv
```

## Sign in another way

Your `gh` login is enough for most work. The import uses one of these instead if
you set it:

- **A personal token.** Set `GITHUB_TOKEN` to any token that can read public
  repositories, such as a
  [classic token with the `public_repo` scope](https://github.com/settings/tokens/new?scopes=public_repo&description=all-contributors-import-script):

  ```sh
  GITHUB_TOKEN=... pnpm find-files
  ```

- **The import app.** Set `GITHUB_APP_ID` and `GITHUB_PRIVATE_KEY`, as described
  below. If `GITHUB_TOKEN` is also set, the token is used.

### Sign in as the import app

The workflows sign in as the all-contributors-import GitHub App. Do the same to
test the app's credentials, or to run `scripts/check-new-contributions.js`, which
only works with the app.

You need admin access to the app to create a private key. If you don't have it,
ask an all-contributors org owner.

| Value | What it is | Where it comes from |
| ----- | ---------- | ------------------- |
| App ID | Identifies the GitHub App | `355864`. It's on the app's **General** page on GitHub, and stored as the `ALL_CONTRIBUTORS_IMPORT_APP_ID` repository variable. |
| Private key | Proves you're allowed to act as the app | A `.pem` file you create below |
| Installation ID | Identifies where the app is installed | `39496318`, hard-coded in `index.js` and `scripts/check-new-contributions.js` |

#### Create a private key

The app's private key works like a password. Each maintainer creates their own and deletes it when they're done. Never commit it or paste it anywhere.

1. Go to the all-contributors organization on GitHub and open **Settings**.
2. In the left sidebar, open **Developer settings → GitHub Apps**.
3. Next to **all-contributors-import**, click **Edit**.
4. You land on the app's **General** page. Check that the **App ID** near the top is `355864`.
5. In the left sidebar, click **Credentials**, then open the **Key pairs** tab.

   ![The app's Credentials page, with the Client secrets and Key pairs tabs](images/app-credentials-page.png)

6. Click **New key**. A `.pem` file containing the new key downloads.

   The Key pairs tab may already list other keys. One of them is probably the key the workflows use. Delete only keys you created.

#### Store the key outside the repo

Move the key into a folder that isn't part of any repository, so it can't be committed by accident.

1. Find the file you just downloaded. Its name ends in `.pem`:

   ```sh
   ls ~/Downloads/*.pem
   ```

   If more than one file shows up, pick the one named `all-contributors-import.<today's date>.private-key.pem`. Keys for other apps won't work.

2. Move it to `~/.keys/import.pem` and make it readable only by you. Replace `<file name>` with the name from the previous command:

   ```sh
   mkdir -p ~/.keys
   mv ~/Downloads/<file name>.pem ~/.keys/import.pem
   chmod 600 ~/.keys/import.pem
   ```

#### Run the import as the app

```sh
GITHUB_APP_ID=355864 GITHUB_PRIVATE_KEY="$(cat ~/.keys/import.pem)" \
  pnpm find-files
```

One of the first log lines is `Current rate limit`. If you see it, the key, the
app ID and the installation ID are all correct. If the run stops with an error
instead:

| Error mentions | Likely cause |
| -------------- | ------------ |
| `/app/installations/39496318/access_tokens` and `404` | The app was reinstalled, so the installation ID changed. Update the ID in `index.js` and `scripts/check-new-contributions.js`. |
| `401` or `A JSON web token could not be decoded` | The key doesn't match the app, or the `.pem` file is incomplete. Create a new key. |

#### Delete the key when you're done

First delete it from the app's **Credentials → Key pairs** page, then from your
computer:

```sh
rm ~/.keys/import.pem
```

## Check one owner's repositories without changing the data

To test a change on a few repositories you know, use
`scripts/check-new-contributions.js`. It reads the new commits to one owner's
`.all-contributorsrc` files and reports what the import would add. It doesn't
change anything in `data/`.

You need to [sign in as the import app](#sign-in-as-the-import-app). Then, from
the root of this repo:

```sh
GITHUB_APP_ID=355864 GITHUB_PRIVATE_KEY="$(cat ~/.keys/import.pem)" \
  node scripts/check-new-contributions.js pyOpenSci
```

The owner name must match `owner_login` in `data/source-files.csv`, including
case. For each file it prints two numbers:

- **found**: what the import reads from the new commits, before filtering. It
  includes everyone already in the file.
- **new**: what's left after dropping credits already in `data/contributions/`.
  This is what the import would record.

The new credits are saved to `.results/new-contributions-<owner>.csv`. The next
import run deletes that folder, so to keep the file, add another path as a second
argument.

## How the import works

Two scheduled workflows run the import script ([bin/cli.js](bin/cli.js)) and
commit the results to [data/](data):

| Workflow | When | What it does | Writes |
| -------- | ---- | ------------ | ------ |
| [Find config files](.github/workflows/find-config-files.yml) | Saturday | Finds new `.all-contributorsrc` files | `data/source-files.csv`, `data/removed-files.csv` |
| [Update credits](.github/workflows/update-credits.yml) | Sunday (turned off for now) | Loads new credits from every known file | `data/endorsements.csv`, `data/source-files.csv`, `data/removed-files.csv` |

The two workflows share a concurrency group, so they never write the CSV files
at the same time.

```mermaid
flowchart TD
    subgraph find["Find config files (Saturday)"]
        A["Search GitHub code for<br/>filename:all-contributorsrc"] --> B{"Already in source-files.csv<br/>or removed-files.csv?"}
        B -- yes --> B1["Skip"]
        B -- no --> CP{"Same blob SHA as a known file<br/>in another repo, and a real config?"}
        CP -- yes --> R2[("data/removed-files.csv<br/>as a duplicate")]
        CP -- no --> C["Save blob SHA from the search result<br/>and look up created and last-updated dates"]
        C --> S[("data/source-files.csv")]
    end

    subgraph credits["Update credits (Sunday)"]
        S --> D{"File still exists?"}
        D -- no --> R[("data/removed-files.csv")]
        D -- yes --> E{"History loaded before?<br/>(last_commit_sha set)"}
        E -- no --> F["Load the file's full history"]
        E -- yes --> G{"Blob SHA changed?"}
        G -- no --> G1["Skip"]
        G -- yes --> H["Load commits since last_updated_at"]
        F --> I["Compare each version with the one before<br/>and record each added contribution"]
        H --> I
        I --> J["Drop credits already in the data"]
        J --> K[("data/endorsements.csv")]
    end
```

### How config files are found

The [Find config files](.github/workflows/find-config-files.yml) workflow runs
`node bin/cli.js --search-only`:

1. It searches public GitHub with the
   [`GET /search/code` API](https://docs.github.com/rest/search#search-code) for
   `filename:all-contributorsrc`. Code search returns at most 1,000 results per
   query, so the search is split by file size into ranges that each return fewer
   than 1,000 ([lib/search-source-files.js](lib/search-source-files.js)).
2. It skips files already in `data/source-files.csv` or `data/removed-files.csv`.
   A file is identified by its repository ID and path, so a renamed or
   transferred repository still matches.
3. It checks whether a new file is a copy of a known file (see
   [How copies are spotted](#how-copies-are-spotted)).
   A copy goes to `data/removed-files.csv` instead.
4. It adds each other new file to `data/source-files.csv` with:
   - `last_file_sha`: the file's blob SHA, taken from the search result at no
     extra cost
   - `created_at` and `last_updated_at`: the dates of the file's oldest and newest
     commits, looked up 50 files per GraphQL request
     ([lib/get-file-dates.js](lib/get-file-dates.js))
   - `last_commit_sha`: left empty. This tells the Update credits workflow that
     the file's history has never been loaded.

### How copies are spotted

The same `.all-contributorsrc` file often appears in more than one repository.
This happens when someone copies a repository into another one, creates a new
repository from a template or course, or forks a repository. Without a check,
each copy would count as a separate project using All Contributors, and its
contributors would be credited again.

To find copies, we use each file's **blob SHA**: a hash of the file's exact
contents. Two files with the same blob SHA are byte-for-byte identical, wherever
they live.

- When the Find config files workflow sees a new file with the same blob SHA as
  a known file in another repository, and the file is a real config (valid JSON with a `projectName`
  and at least one contributor), it adds the new file to
  `data/removed-files.csv` as a `duplicate`, with `duplicate_of` pointing to
  the original. Blank templates and broken files aren't treated as copies,
  because many unrelated repositories start from the same one.
- Nothing is deleted. A copy stays in `removed-files.csv`, so it isn't added
  again, and it can be brought back if it becomes its own project.

How the original is picked in each group, and the limits of this check, are in
[DEV-PLAN.md](DEV-PLAN.md#decisions-made).

### How credits are loaded

The [Update credits](.github/workflows/update-credits.yml) workflow runs
`node bin/cli.js --credits-only` and checks every file in
`data/source-files.csv`:

1. If the file no longer exists, its row moves to `data/removed-files.csv`.
2. If its history was never loaded (`last_commit_sha` is empty), it loads every
   commit that changed the file.
3. Otherwise it compares the file's current blob SHA with `last_file_sha`. If
   they match, the file hasn't changed and is skipped. If they differ, it loads
   only the commits after `last_updated_at`.
4. Commits are loaded with GraphQL, which also returns each commit's pull
   request. When a commit came from a merged pull request, the merge commit is
   used, so commits that only lived in a pull request aren't counted.
5. Each version of the file is downloaded and compared with the version before
   it. Each added contribution type becomes one credit. Removals are ignored.
6. It drops credits already in `data/endorsements.csv`
   ([lib/keep-new-endorsements.js](lib/keep-new-endorsements.js)), appends the
   rest with new `seq` numbers, and updates the file's row in
   `data/source-files.csv`.

Some details that affect the data:

- **Who gets recorded as the creator.** Whoever merged the pull request. Without
  one, it's the committer, or else the commit's author. If none of them has a
  linked GitHub account, the credit is skipped.
- **Renamed files.** If the config file was renamed, its history under the old
  name is loaded too.
- **Invalid versions.** A version of the file with invalid JSON is skipped.
- **Deleted accounts.** Usernames are looked up to get their GitHub IDs. Credits
  for accounts that no longer exist are dropped.

The history comes from
[lib/get-all-commits-for-file.js](lib/get-all-commits-for-file.js), and the
comparison is in
[lib/find-repository-file-endorsements.js](lib/find-repository-file-endorsements.js).

This part has known bugs, such as reading files in subfolders from the wrong
path. They're listed in
[DEV-PLAN.md](DEV-PLAN.md#phase-1-stop-the-damage).

## Change a workflow

Use readable version tags in `uses:` lines. After changing one, regenerate the
pinned versions in `.github/workflows/actions.lock` with `gh actions-lock`. CI
checks them with `gh actions-lock --verify`.
