# Development

This guide is for maintainers who want to test the import collector on their own computer. For how the workflow and the data work, see [docs.md](docs.md).

## Checking one owner's repos without changing the data

To test a collector change on a few repos you know, before a full run, use `scripts/check-new-contributions.js`. It reads the commits since our data ends for one owner's `.all-contributorsrc` files, and reports what the collector would add. It doesn't change anything in `data/`.

You need the same private key as for a full run (see [Step 1](#step-1-create-a-private-key) and [Step 2](#step-2-store-the-key-outside-the-repo) below). Then, from the root of this repo:

```sh
GITHUB_APP_ID=355864 GITHUB_PRIVATE_KEY="$(cat ~/.keys/import.pem)" \
  node scripts/check-new-contributions.js pyOpenSci
```

The owner name must match `owner_login` in `data/source-files.csv`, including case. For each file it prints two numbers:

- **found**: what the collector reads from the new commits, before filtering. It includes everyone already in the file.
- **new**: what's left after dropping contributions already in `data/contributions/`. This is what the collector would record.

The new contributions are saved to `.results/new-contributions-<owner>.csv`. To save them somewhere else, add a path as a second argument.

## Searching for new config files with your own GitHub login

This runs the same search as the Find config files workflow, signed in as you instead of the app. You don't need the app's private key, only the [GitHub CLI](https://cli.github.com/) signed in with `gh auth login`.

From the root of this repo:

```sh
gh auth login   # once, if you aren't signed in
pnpm install
pnpm find-files
```

`pnpm find-files` runs `node bin/cli.js --search-only`. With no app credentials set, the collector signs in with your `gh` login. It skips rechecking known files and adds new ones to `data/source-files.csv` with only the owner, repo and path. The Update credits workflow fills in their dates and credits later. The run's outputs go to `import-output.txt` in your system's temp folder.

The search is split into file-size ranges, so it can read past GitHub's 1,000-result limit. Each range shows up in the logs as a `search range` line with its query and `total`. GitHub allows about 10 code searches a minute, so the collector pauses and retries when it hits that limit. Expect the run to take a while.

When it's done, see how many files were added, then undo the change. The workflow commits data itself:

```sh
git diff --stat data/source-files.csv
git checkout data/
```

`pnpm update-credits` does the other half: it rechecks known files and loads their credits, which takes much longer.

## Running the collector locally

Run the collector on your own computer to test a change before it reaches the daily workflow. Examples: a code change, a Node upgrade, or new app credentials.

A local run is safe. It doesn't push anything or notify anyone. It does change the data files in your copy of the repo, and step 5 shows how to undo that.

### What you need

- **Node.js** 22.22.0 or newer. The version we develop on is in `.nvmrc`. With nvm, run `nvm use`.
- **pnpm** 12. Run `corepack enable` once, and the version pinned in `package.json` is used automatically.
- **A clone of this repo** with no uncommitted changes. Check with `git status`.
- **Admin access to the all-contributors-import GitHub App.** You need it to create a private key. If you don't have it, ask an all-contributors org owner.

These are the three values the collector uses to sign in:

| Value | What it is | Where it comes from |
| ----- | ---------- | ------------------- |
| App ID | Identifies the GitHub App | `355864`. You can find it on the app's **General** page on GitHub. It's also stored as the `ALL_CONTRIBUTORS_IMPORT_APP_ID` repository variable. |
| Private key | Proves you are allowed to act as the app | A `.pem` file you create in step 1 |
| Installation ID | Identifies where the app is installed | `39496318`, hard-coded in `index.js`. Step 4 checks it. |

### Step 1: Create a private key

The app's private key works like a password. Each maintainer creates their own and deletes it when they're done. Never commit it or paste it anywhere.

1. Go to the all-contributors organization on GitHub and open **Settings**.
2. In the left sidebar, open **Developer settings → GitHub Apps**.
3. Next to **all-contributors-import**, click **Edit**.
4. You land on the app's **General** page. Check that the **App ID** near the top is `355864`.
5. In the left sidebar, click **Credentials**, then open the **Key pairs** tab.

   ![The app's Credentials page, with the Client secrets and Key pairs tabs](images/app-credentials-page.png)

6. Click **New key**. A `.pem` file containing the new key downloads.

   The Key pairs tab may already list other keys. One of them is probably the key the daily workflow uses. Delete only keys you created.

### Step 2: Store the key outside the repo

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

### Step 3: Install dependencies

From the root of this repo:

```sh
pnpm install
```

### Step 4: Run the collector

From the root of this repo:

```sh
GITHUB_APP_ID=355864 \
GITHUB_PRIVATE_KEY="$(cat ~/.keys/import.pem)" \
GITHUB_OUTPUT=/tmp/import-output.txt \
node bin/cli.js | pnpm exec pino-pretty
```

What each line does:

- `GITHUB_APP_ID` and `GITHUB_PRIVATE_KEY` let the collector sign in as the app.
- `GITHUB_OUTPUT` is where the collector writes its results. GitHub Actions sets it automatically. Locally you must set it yourself. Otherwise the collector writes to a file named `undefined` in the repo.
- `pnpm exec pino-pretty` makes the logs readable.

**Check that sign-in worked.** One of the first log lines is `Current rate limit`. If you see it, the key, the app ID, and the installation ID are all correct.

If instead the run stops with an error:

| Error mentions | Likely cause |
| -------------- | ------------ |
| `/app/installations/39496318/access_tokens` and `404` | The app was reinstalled, so the installation ID changed. Update the ID in `index.js`. |
| `401` or `A JSON web token could not be decoded` | The key doesn't match the app, or the `.pem` file is incomplete. Create a new key. |

**Let it run.** The collector checks every file in `data/source-files.csv` (about 7,400) and then searches for new ones. Expect it to take a long time, and to pause when it reaches GitHub's rate limit. You can stop it at any time with `Ctrl+C`.

### Step 5: Check the results and clean up

1. See whether new credits were found:

   ```sh
   cat /tmp/import-output.txt
   ```

   If credits were found, the file contains `hasUpdate=1`, `startSeq`, and `endSeq`. The new rows are `startSeq` through `endSeq` in `data/endorsements.csv`. If the file is empty or missing, nothing new was found.

2. Undo the changes to the data files. Don't commit data from a local run, because the daily workflow commits data itself:

   ```sh
   git checkout data/
   git status
   ```

   `git status` should show no changes. The `.results/` debug folder is ignored by git, so you can leave it or delete it.

3. If you're done testing, delete the key. First delete it from the app's **Credentials → Key pairs** page, then on your computer:

   ```sh
   rm ~/.keys/import.pem
   ```
