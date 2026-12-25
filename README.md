# `import`

Tracking data from `.all-contributorsrc` files across public GitHub repositories.

This repository keeps a record of how widely and how deeply All Contributors
tools are used in public GitHub repositories. We track both the repositories
that have an `.all-contributorsrc` file and how often those files are updated
to add contributors and contribution types.

- Contribution data: [data/endorsements.csv](data/endorsements.csv)
- Config files we've found: [data/source-files.csv](data/source-files.csv)

> [!IMPORTANT]
> **Work in progress:** the credits data is also being split into one file per
> year in [data/contributions/](data/contributions). The import still reads and
> writes `data/endorsements.csv`, and the two don't match yet.

## Usage

### Run the import locally

You need Node.js 22.22.0 or newer and pnpm 12 to run the scripts in this repo.

> [!TIP]
> Run `corepack enable` once to use the pnpm version pinned in `package.json`.

From the root of this repo:

```sh
pnpm install
pnpm find-files       # run the Find config files workflow: search GitHub for new .all-contributorsrc files
pnpm update-credits   # run the Update credits workflow: load new credits from known files
```

Both commands change the CSV files in `data/`. Local runs are for testing only.
Don't commit data from a local run: the GitHub Actions workflows commit data
themselves.

`pnpm update-credits` checks every known file, so it takes hours. To test a
change on a few repositories first, see [DEVELOPMENT.md](DEVELOPMENT.md).

### Sign in to GitHub

The import scripts need GitHub authentication to call the API. The simplest
way is to sign in with the [GitHub CLI](https://cli.github.com/). Do this once:

```sh
gh auth login
```

After that, `pnpm find-files` and `pnpm update-credits` use your `gh` login
automatically. You don't need to set anything else.

If you don't want to use the GitHub CLI, you can sign in another way:

- **With a personal token.** Set `GITHUB_TOKEN` to any token that can read
  public repositories, such as a
  [classic token with the `public_repo` scope](https://github.com/settings/tokens/new?scopes=public_repo&description=all-contributors-import-script):

  ```sh
  GITHUB_TOKEN=... pnpm find-files
  ```

- **As the import app.** Set `GITHUB_APP_ID` and `GITHUB_PRIVATE_KEY`. This is
  how the workflows sign in. Creating a key needs admin access to the app; see
  [DEVELOPMENT.md](DEVELOPMENT.md).

If you set either of these, it's used instead of your `gh` login.

### Save the logs

The import script writes its logs as raw JSON, one line per event:

```json
{"level":30,"msg":"search range","total":15168}
```

The pnpm scripts pipe this through [pino-pretty](https://github.com/pinojs/pino-pretty),
which turns it into the readable lines you see in your terminal. The raw JSON
isn't saved anywhere.

To save the raw logs while you watch the readable ones, run the script without
pnpm and pipe the output yourself (Linux or macOS):

```sh
mkdir -p .results
node bin/cli.js --search-only | tee .results/import.jsonl | npx pino-pretty
```

## How it works

Two scheduled workflows run the import script ([bin/cli.js](bin/cli.js)) and
commit the results to [data/](data):

| Workflow | When | What it does | Writes |
| -------- | ---- | ------------ | ------ |
| [Find config files](.github/workflows/find-config-files.yml) | Mon, Wed, Fri | Finds new `.all-contributorsrc` files | `data/source-files.csv` |
| [Update credits](.github/workflows/update-credits.yml) | Sunday | Loads new credits from every known file | `data/endorsements.csv`, `data/source-files.csv`, `data/removed-files.csv` |

The two workflows share a concurrency group, so they never write the CSV files
at the same time.

```mermaid
flowchart TD
    subgraph find["Find config files (Mon, Wed, Fri)"]
        A["Search GitHub code for<br/>filename:all-contributorsrc"] --> B{"Already in<br/>source-files.csv?"}
        B -- yes --> B1["Skip"]
        B -- no --> C["Save blob SHA from the search result<br/>and look up created and last-updated dates"]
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

### How source files are collected

> [!IMPORTANT]
> **Work in progress:** saving the blob SHA and dates for new files (step 3
> below) is in an open pull request. Until it merges, new files are added with
> only the owner, repository and path.

The [Find config files](.github/workflows/find-config-files.yml) workflow runs
`node bin/cli.js --search-only`:

1. It searches public GitHub with the
   [`GET /search/code` API](https://docs.github.com/rest/search#search-code) for
   `filename:all-contributorsrc`. Code search returns at most 1,000 results per
   query, so the search is split by file size into ranges that each return fewer
   than 1,000 ([lib/search-source-files.js](lib/search-source-files.js)).
2. It skips files already in `data/source-files.csv`. A file is identified by its
   repository ID and path, so a renamed or transferred repository still matches.
3. It adds each new file to `data/source-files.csv` with:
   - `last_file_sha`: the file's blob SHA, taken from the search result at no
     extra cost
   - `created_at` and `last_updated_at`: the dates of the file's oldest and newest
     commits, looked up 50 files per GraphQL request
     ([lib/get-file-dates.js](lib/get-file-dates.js))
   - `last_commit_sha`: left empty. This tells the Update credits workflow that
     the file's history has never been loaded.

#### Columns in `source-files.csv`

| Column | What it holds | Set by |
| ------ | ------------- | ------ |
| `owner_id`, `owner_login` | The repository owner's GitHub ID and username | Find config files |
| `repo_id`, `repo_name` | The repository's GitHub ID and name | Find config files |
| `path` | Where the file is in the repository | Find config files |
| `last_commit_sha` | The last commit whose credits were loaded. Empty until the file's history is loaded for the first time. | Update credits |
| `last_updated_at` | The date of the file's newest commit. Update credits loads only commits after it. | Both |
| `last_file_sha` | The file's blob SHA, a hash of its contents. Used to tell whether the file changed and to spot copies. | Both |
| `created_at` | The date of the file's oldest commit | Both |

`removed-files.csv` has the same columns plus `removed_at`, the date the file
was found to be gone.

### How credits are loaded

> [!IMPORTANT]
> **Work in progress:** comparing blob SHAs and treating an empty
> `last_commit_sha` as "never loaded" (steps 2 and 3 below) are in an open pull
> request. Until it merges, the workflow compares the file's `etag` instead.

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
5. For each commit, it compares the file's contributors with the version before
   and records one credit for each contribution type added.
6. It drops credits already in `data/endorsements.csv`
   ([lib/keep-new-endorsements.js](lib/keep-new-endorsements.js)), appends the
   rest with new `seq` numbers, and updates the file's row in
   `data/source-files.csv`.

## How we spot duplicate config files

> [!IMPORTANT]
> **Work in progress:** skipping duplicates isn't built yet. Today every copy
> is still loaded and counted.

The same `.all-contributorsrc` file often appears in more than one repository.
This happens when someone:

- downloads a repository and commits it into another one, or creates a new
  repository from it (common with courses and templates)
- forks a repository (code search leaves out most forks, but some get through,
  and some forks grow into separate projects)

Without a check, each copy would count as a separate project using All
Contributors, and its contributors would be credited again in the credits data.

To find copies, we use each file's **blob SHA**: a hash of the file's exact
contents. Two files with the same blob SHA are byte-for-byte identical, wherever
they live. Among identical files, the one with the **earliest `created_at`** is
treated as the original, and the others are skipped when credits are loaded.

Nothing is deleted. Copies stay in `source-files.csv`. If a copy is edited
later, its blob SHA changes, it no longer matches the original, and its credits
are loaded like any other file's.

## How this repo relates to the dashboard repo

All Contributors usage data is collected in two repositories today:

- **This repo (`import`)** collects credits from `.all-contributorsrc` files:
  which repositories use All Contributors and which contributions they record.
- **[`dashboard`](https://github.com/all-contributors/dashboard)** collects
  usage of the All Contributors app (installations, repositories, stars, and
  the pull requests the bot opens) and publishes it as a dashboard on GitHub
  Pages.

These two repos happened by accident rather than being strategically designed
to work together. App usage used to be collected by the `stats.yml` workflow in
the [app repo](https://github.com/all-contributors/app). That workflow ran for
hours, and its upload to Logflare was failing, so the data was never saved
anywhere! We moved stats collection into a new `dashboard` repo and rewrote the
workflow to be much more efficient (hours went to 30 minutes!!).

The import repo was found AFTER that work was done. The name `import` didn't
imply data collection, so it was missed.

The dashboard repo already has its tooling in place, which is why we might
prefer moving in that direction. Before adding tooling to import, it might make
more sense to:

1. Rewrite import in TypeScript.
2. Move it over to the dashboard repo.

The dashboard repo could get a different name if we want (or not?).

The license here is ISC, and the dashboard repo is BSD-3-Clause. Both are
permissive, so it should be OK to merge the two repos, but the merged repo
needs to pick one license.

> [!NOTE]
> **Proposal:** move import into the dashboard repo. The
> dashboard would display both app usage and the credits data collected here.
> do this after the data structure is figured out here to avoid huge files in the dashboard repo bloating git history.

## License

[ISC](LICENSE)
