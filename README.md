# `import`

Tracking usage data from `.all-contributorsrc` files across public GitHub repositories.

This repository keeps a record of how widely and how deeply All Contributors
tools are used in public GitHub repositories. We track both the repositories
that have an `.all-contributorsrc` file and how often those files are updated
to add contributors and contribution types.

- Contribution data, one file per year: [data/contributions/](data/contributions)
- Config files we've found: [data/source-files.csv](data/source-files.csv)
- Config files we've set aside (copies, deleted repos): [data/removed-files.csv](data/removed-files.csv)

> [!IMPORTANT]
> **Work in progress:** the Update credits workflow is turned off while we fix
> the collector, so the credits data stops at 2024-02-05. The collector still
> reads and writes the older `data/endorsements.csv`, which is being replaced by
> the yearly files. See [DEV-PLAN.md](DEV-PLAN.md) for the plan and history.

## Get started

You need Node.js 22.22.0 or newer, pnpm 12 and the
[GitHub CLI](https://cli.github.com/).

> [!TIP]
> Run `corepack enable` once to use the pnpm version pinned in `package.json`.

From the root of this repo:

```sh
gh auth login      # once, if you aren't signed in to GitHub locally
pnpm install
pnpm find-files    # search GitHub for new .all-contributorsrc files
```

This adds any new files it finds to the CSV files in `data/`. Local runs are for
testing only, so undo the changes when you're done:

```sh
git restore data/
```

The other command, `pnpm update-credits`, loads new credits from every known
file. It's a work in progress while we optimize it: for now, a run takes hours.

See [DEVELOPMENT.md](DEVELOPMENT.md) for more on both commands, testing a change
on a few repositories, and other ways to sign in.

## How it works

Two GitHub Actions workflows collect the data and commit it to [data/](data):

1. **[Find config files](.github/workflows/find-config-files.yml)** runs every
   Saturday. It searches public GitHub for new `.all-contributorsrc` files.
2. **[Update credits](.github/workflows/update-credits.yml)** (turned off for
   now) reads the history of each file and records a credit each time someone is
   given a new contribution type.

The data comes only from the config files, so it includes contributions added
with the bot, with the CLI or by hand. For the details, see
[How the import works](DEVELOPMENT.md#how-the-import-works).

## The data

### Contributions: `data/contributions/YYYY.csv`

Each row is one credit: one person given one contribution type in one
repository. For example, `@all-contributors please add @jane for code, doc` adds
two rows. The code calls a credit an "endorsement".

| Column | What it holds |
| ------ | ------------- |
| `seq` | The row's number. The yearly files have gaps, because repeat credits were removed. |
| `owner_id`, `owner_login` | The repository owner's GitHub ID and username |
| `repo_id`, `repo_name` | The repository's GitHub ID and name |
| `creator_user_id`, `creator_user_login` | Whoever merged the pull request that added the credit. Without a pull request, the committer, or else the commit's author. This isn't always the person who asked for the credit. |
| `recipient_user_id`, `recipient_user_login` | The person credited |
| `type` | The contribution type, in lowercase |
| `created_at` | When the pull request was merged, or the commit date if there was no pull request |
| `source_context_url` | The pull request's URL, or the commit's URL if there was no pull request |

The older `data/endorsements.csv` has the same columns, but it also includes
repeat credits that inflate the counts. Use the yearly files instead.

### Config files: `data/source-files.csv`

Each row is one `.all-contributorsrc` file.

| Column | What it holds | Set by |
| ------ | ------------- | ------ |
| `owner_id`, `owner_login` | The repository owner's GitHub ID and username | Find config files |
| `repo_id`, `repo_name` | The repository's GitHub ID and name | Find config files |
| `path` | Where the file is in the repository | Find config files |
| `last_commit_sha` | The last commit whose credits were loaded. Empty until the file's history is loaded for the first time. | Update credits |
| `last_updated_at` | The date of the file's newest commit. Update credits loads only commits after it. | Both |
| `last_file_sha` | The file's blob SHA, a hash of its contents. Used to tell whether the file changed and to spot copies. | Both |
| `created_at` | The date of the file's oldest commit | Both |

### Files we've set aside: `data/removed-files.csv`

This file has the same columns as `source-files.csv`, plus:

| Column | What it holds |
| ------ | ------------- |
| `removed_at` | When the file was set aside |
| `removed_reason` | `duplicate` (a copy of another file), `deleted` (the repo is gone), `blocked` (GitHub blocked the repo) or `file-removed` (the repo exists but the file doesn't) |
| `duplicate_of` | For a copy, the original's `repo_id/path`. Empty otherwise. |

## Documentation

- [DEVELOPMENT.md](DEVELOPMENT.md): how to run, test and change the import, and
  how it works
- [DEV-PLAN.md](DEV-PLAN.md): what we're working on next, the decisions we've
  made, and the history of the project

## Related repositories

The [`dashboard`](https://github.com/all-contributors/dashboard) repo collects
usage of the All Contributors app (installations, stars, and the pull requests
the bot opens). There's a proposal to move this repo into it; see
[DEV-PLAN.md](DEV-PLAN.md#proposal-move-import-into-the-dashboard-repo).

## License

[ISC](LICENSE)
