// @ts-check

/**
 * Read-only check: what would the collector record for one owner's
 * `.all-contributorsrc` files today? Writes nothing to data/.
 *
 *     GITHUB_APP_ID=355864 GITHUB_PRIVATE_KEY="$(cat ~/.keys/import.pem)" \
 *       node scripts/check-new-contributions.js <owner> [output.csv]
 *
 * Example:
 *
 *     ... node scripts/check-new-contributions.js pyOpenSci
 *
 * For each of the owner's files in data/source-files.csv, it reads the
 * commits since the date our data ends and prints two numbers:
 *
 * - found: what the collector gets from those commits, before filtering.
 *   The first commit is compared with an empty contributor list, so this
 *   includes everyone already in the file.
 * - new: what is left after dropping contributions already in
 *   data/contributions/*.csv (lib/keep-new-endorsements.js). This is what
 *   the collector would add.
 *
 * The new contributions are written to a CSV (default:
 * .results/new-contributions-<owner>.csv), with the same columns as
 * data/contributions/*.csv minus `seq`.
 *
 * Use it to check a change to the collector on a small, known set of repos
 * before running the whole thing. The owner name must match `owner_login`
 * in data/source-files.csv exactly, including case.
 */

import { readFile, readdir, writeFile, mkdir } from "node:fs/promises";
import { dirname } from "node:path";

import pino from "pino";

import { signIn } from "../lib/sign-in.ts";
import { findRepositoryFileEndorsements } from "../lib/find-repository-file-endorsements.js";
import { keepNewEndorsements } from "../lib/keep-new-endorsements.js";
import { endorsementToUniqueKey } from "../lib/endorsement-to-unique-key.js";
import {
  ENDORSEMENTS_COLUMNS,
  SOURCE_FILES_COLUMNS,
  SOURCE_FILES_PATH,
} from "../lib/constants.ts";

const CONTRIBUTIONS_DIR = "data/contributions";

const [owner, outputPath = `.results/new-contributions-${owner}.csv`] =
  process.argv.slice(2);

if (!owner) {
  console.error("Usage: node scripts/check-new-contributions.js <owner> [output.csv]");
  process.exit(1);
}

/**
 * @param {readonly string[]} columns
 * @param {string} line
 * @returns {Record<string, string>}
 */
const toObject = (columns, line) =>
  Object.fromEntries(line.split(",").map((value, i) => [columns[i], value]));

/** @param {string} path */
const readRows = async (path) =>
  (await readFile(path, "utf8")).trim().split("\n").slice(1);

// 1. Contributions already in the data, for this owner's repos only
const known = new Set();
let latestCreditAt = "";

const yearFiles = (await readdir(CONTRIBUTIONS_DIR)).filter((f) => f.endsWith(".csv"));
for (const name of yearFiles) {
  for (const line of await readRows(`${CONTRIBUTIONS_DIR}/${name}`)) {
    const row = toObject(ENDORSEMENTS_COLUMNS, line);
    if (row.owner_login !== owner) continue;
    // @ts-expect-error CSV values are strings
    known.add(endorsementToUniqueKey(row));
    if (row.created_at > latestCreditAt) latestCreditAt = row.created_at;
  }
}

// 2. This owner's source files
const sourceFiles = (await readRows(SOURCE_FILES_PATH))
  .map((line) => toObject(SOURCE_FILES_COLUMNS, line))
  .filter((row) => row.owner_login === owner)
  .map((row) => ({
    owner: row.owner_login,
    ownerId: Number(row.owner_id),
    repo: row.repo_name,
    repoId: Number(row.repo_id),
    path: row.path,
    lastCommitSha: row.last_commit_sha,
    lastUpdatedAt: row.last_updated_at,
    lastFileSha: row.last_file_sha,
  }));

if (sourceFiles.length === 0) {
  console.error(`No files for "${owner}" in ${SOURCE_FILES_PATH} (case matters).`);
  process.exit(1);
}

// 3. Ask GitHub for commits since last fetch, then filter
const octokit = await signIn();

// findRepositoryFileEndorsements writes debug files here
await mkdir(".results", { recursive: true });

/** @type {import("..").State} */
const state = {
  userIdByLogin: {},
  numEndorsements: 0,
  knownSourceFiles: {},
  knownEndorsements: known,
};

const latest = latestCreditAt ? `, the last update was ${latestCreditAt.slice(0, 10)}` : "";
console.log(`${owner}: ${known.size} contributions already in ${CONTRIBUTIONS_DIR}${latest}\n`);

const allNew = [];
for (const sourceFile of sourceFiles) {
  const result = await findRepositoryFileEndorsements(
    octokit,
    pino({ level: "warn" }),
    state,
    sourceFile
  );
  const found = result?.endorsements ?? [];
  const kept = keepNewEndorsements(found, known);
  allNew.push(...kept);

  console.log(
    `${sourceFile.repo} (data ends ${sourceFile.lastUpdatedAt}): ${found.length} found, ${kept.length} new`
  );
  for (const e of kept) {
    console.log(`   + ${e.recipient_user_login} ${e.type} ${e.created_at}`);
  }
}

// 4. Write the new contributions to a CSV
const columns = ENDORSEMENTS_COLUMNS.slice(1);
const csv = [
  columns.join(","),
  ...allNew.map((e) => columns.map((column) => e[column]).join(",")),
].join("\n");

await mkdir(dirname(outputPath), { recursive: true });
await writeFile(outputPath, csv + "\n");
console.log(`\n${allNew.length} new contributions written to ${outputPath}`);
