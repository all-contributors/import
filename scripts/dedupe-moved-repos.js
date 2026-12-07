// @ts-check

/**
 * One-time script: remove credits that were recorded twice because a repo
 * was moved to another owner or renamed.
 *
 *     GITHUB_TOKEN=$(gh auth token) node scripts/dedupe-moved-repos.js
 *
 * Why: until the keys in lib/ were fixed, the collector identified a repo
 * by its owner and name. When a repo moved (for example
 * alan-turing-institute/the-turing-way to the-turing-way/the-turing-way),
 * search found it under the new name, treated it as a new file, and read its
 * whole history again. Every credit was added a second time.
 *
 * What it does:
 *
 * 1. Finds every `repo_id` that appears under more than one owner or name,
 *    in data/source-files.csv or data/contributions/*.csv.
 * 2. Asks GitHub for each one's current owner and name
 *    (GET /repositories/{id}). Read-only, public data.
 * 3. In each data/contributions/YYYY.csv, two rows are duplicates when
 *    repo_id, creator, recipient, type, created_at and source_context_url
 *    all match (only seq, owner and repo name may differ, including the
 *    owner and repo name inside source_context_url). It keeps the copy
 *    under the current owner and name. If the repo no longer exists, or no
 *    copy uses the current name, it keeps the copy with the highest seq
 *    (the most recently recorded). Rows keep their order. `seq` is left
 *    as is, so it has gaps afterwards.
 * 4. In data/source-files.csv, keeps one entry per repo_id + path: the one
 *    with the latest last_updated_at (on a tie, the later line). If GitHub
 *    returned the repo, that entry gets the current owner and name.
 * 5. Prints row counts before and after.
 *
 * It rewrites the files in place. Check the result with `git diff --stat`,
 * and undo it with `git checkout data/`.
 */

import { readFile, writeFile, readdir } from "node:fs/promises";

import {
  ENDORSEMENTS_COLUMNS,
  SOURCE_FILES_COLUMNS,
  SOURCE_FILES_PATH,
} from "../lib/constants.js";

const CONTRIBUTIONS_DIR = "data/contributions";

const token = process.env.GITHUB_TOKEN;
if (!token) {
  console.error("Set GITHUB_TOKEN, e.g. GITHUB_TOKEN=$(gh auth token)");
  process.exit(1);
}

const col = (/** @type {string[]} */ columns, /** @type {string} */ name) => {
  const i = columns.indexOf(name);
  if (i === -1) throw new Error(`Missing column ${name}`);
  return i;
};

// credit columns
const C = {
  seq: col(ENDORSEMENTS_COLUMNS, "seq"),
  ownerId: col(ENDORSEMENTS_COLUMNS, "owner_id"),
  ownerLogin: col(ENDORSEMENTS_COLUMNS, "owner_login"),
  repoId: col(ENDORSEMENTS_COLUMNS, "repo_id"),
  repoName: col(ENDORSEMENTS_COLUMNS, "repo_name"),
  creator: col(ENDORSEMENTS_COLUMNS, "creator_user_id"),
  recipient: col(ENDORSEMENTS_COLUMNS, "recipient_user_id"),
  type: col(ENDORSEMENTS_COLUMNS, "type"),
  createdAt: col(ENDORSEMENTS_COLUMNS, "created_at"),
  url: col(ENDORSEMENTS_COLUMNS, "source_context_url"),
};

// source-file columns
const S = {
  ownerId: col(SOURCE_FILES_COLUMNS, "owner_id"),
  ownerLogin: col(SOURCE_FILES_COLUMNS, "owner_login"),
  repoId: col(SOURCE_FILES_COLUMNS, "repo_id"),
  repoName: col(SOURCE_FILES_COLUMNS, "repo_name"),
  path: col(SOURCE_FILES_COLUMNS, "path"),
  lastUpdatedAt: col(SOURCE_FILES_COLUMNS, "last_updated_at"),
};

/**
 * @param {string} path
 * @param {number} numColumns
 * @param {{strict: boolean}} options strict: stop on a row with the wrong
 *   number of columns; otherwise warn and keep the row unchanged
 */
async function readCsv(path, numColumns, { strict }) {
  const [header, ...lines] = (await readFile(path, "utf8"))
    .split("\n")
    .filter((line) => line !== "");
  const rows = lines.map((line, i) => {
    const fields = line.split(",");
    if (fields.length !== numColumns) {
      const message = `${path} line ${i + 2}: ${fields.length} columns, expected ${numColumns}`;
      if (strict) throw new Error(message);
      console.warn(`warning: ${message} (kept unchanged)`);
    }
    return fields;
  });
  return { header, rows };
}

/**
 * @param {string} path
 * @param {string} header
 * @param {string[][]} rows
 */
async function writeCsv(path, header, rows) {
  await writeFile(
    path,
    [header, ...rows.map((r) => r.join(","))].join("\n") + "\n"
  );
}

// ---- read everything

const yearFiles = (await readdir(CONTRIBUTIONS_DIR))
  .filter((f) => /^\d{4}\.csv$/.test(f))
  .sort();

/** @type {Map<string, {header: string, rows: string[][]}>} */
const contributions = new Map();
for (const file of yearFiles) {
  const path = `${CONTRIBUTIONS_DIR}/${file}`;
  contributions.set(path, await readCsv(path, ENDORSEMENTS_COLUMNS.length, { strict: true }));
}
const sourceFiles = await readCsv(SOURCE_FILES_PATH, SOURCE_FILES_COLUMNS.length, {
  // two rows lost last_file_sha to an unescaped regex in index.js (a + in the path)
  strict: false,
});

// ---- 1. repo_ids with more than one owner/name

/** @type {Map<string, Set<string>>} */
const namesByRepoId = new Map();
const addName = (/** @type {string} */ repoId, /** @type {string} */ name) => {
  if (!namesByRepoId.has(repoId)) namesByRepoId.set(repoId, new Set());
  /** @type {Set<string>} */ (namesByRepoId.get(repoId)).add(name);
};
for (const { rows } of contributions.values()) {
  for (const r of rows) addName(r[C.repoId], `${r[C.ownerId]}/${r[C.repoName]}`);
}
for (const r of sourceFiles.rows) {
  addName(r[S.repoId], `${r[S.ownerId]}/${r[S.repoName]}`);
}
const movedRepoIds = [...namesByRepoId]
  .filter(([, names]) => names.size > 1)
  .map(([repoId]) => repoId);

console.log(`${movedRepoIds.length} repos appear under more than one owner or name`);

// ---- 2. current owner and name from GitHub

/** @type {Map<string, {ownerId: string, ownerLogin: string, repoName: string} | null>} */
const current = new Map();
for (const repoId of movedRepoIds) {
  const response = await fetch(`https://api.github.com/repositories/${repoId}`, {
    headers: {
      authorization: `Bearer ${token}`,
      accept: "application/vnd.github+json",
      "x-github-api-version": "2022-11-28",
    },
  });
  if (response.status === 404 || response.status === 451) {
    current.set(repoId, null);
    continue;
  }
  if (!response.ok) {
    throw new Error(`GET /repositories/${repoId}: ${response.status}`);
  }
  const repo = await response.json();
  current.set(repoId, {
    ownerId: String(repo.owner.id),
    ownerLogin: repo.owner.login,
    repoName: repo.name,
  });
}
const gone = [...current.values()].filter((c) => c === null).length;
console.log(`GitHub: ${current.size - gone} found, ${gone} no longer exist`);

// ---- 3. credit rows

// source_context_url includes the owner and repo name at the time it was
// recorded, e.g. github.com/alan-turing-institute/the-turing-way/pull/1 and
// github.com/the-turing-way/the-turing-way/pull/1 are the same PR. Compare
// only the part after owner/repo.
const urlWithoutRepo = (/** @type {string} */ url) =>
  url.replace(/^https:\/\/github\.com\/[^/]+\/[^/]+\//, "");

const creditKey = (/** @type {string[]} */ r) =>
  [
    r[C.repoId],
    r[C.creator],
    r[C.recipient],
    r[C.type],
    r[C.createdAt],
    urlWithoutRepo(r[C.url]),
  ].join(",");

const isCurrent = (/** @type {string[]} */ r) => {
  const c = current.get(r[C.repoId]);
  return Boolean(c && r[C.ownerId] === c.ownerId && r[C.repoName] === c.repoName);
};

/** true if `a` should be kept over `b` */
const better = (/** @type {string[]} */ a, /** @type {string[]} */ b) => {
  if (isCurrent(a) !== isCurrent(b)) return isCurrent(a);
  return Number(a[C.seq]) > Number(b[C.seq]);
};

let creditsBefore = 0;
let creditsAfter = 0;
console.log("");
for (const [path, { header, rows }] of contributions) {
  /** @type {Map<string, string[]>} */
  const keep = new Map();
  for (const r of rows) {
    const key = creditKey(r);
    const kept = keep.get(key);
    if (!kept || better(r, kept)) keep.set(key, r);
  }
  const keptRows = new Set(keep.values());
  const result = rows.filter((r) => keptRows.has(r));

  creditsBefore += rows.length;
  creditsAfter += result.length;
  console.log(`${path}  ${rows.length} → ${result.length}  (-${rows.length - result.length})`);

  if (result.length !== rows.length) await writeCsv(path, header, result);
}
console.log(`credits  ${creditsBefore} → ${creditsAfter}  (-${creditsBefore - creditsAfter})`);

// ---- 4. source files

/** @type {Map<string, string[]>} */
const keepSource = new Map();
for (const r of sourceFiles.rows) {
  const key = `${r[S.repoId]},${r[S.path]}`;
  const kept = keepSource.get(key);
  if (!kept || r[S.lastUpdatedAt] >= kept[S.lastUpdatedAt]) keepSource.set(key, r);
}
const keptSourceRows = new Set(keepSource.values());
let renamed = 0;
const sourceResult = sourceFiles.rows
  .filter((r) => keptSourceRows.has(r))
  .map((r) => {
    const c = current.get(r[S.repoId]);
    if (!c) return r;
    const updated = [...r];
    updated[S.ownerId] = c.ownerId;
    updated[S.ownerLogin] = c.ownerLogin;
    updated[S.repoName] = c.repoName;
    if (updated.join(",") !== r.join(",")) renamed++;
    return updated;
  });

console.log(
  `${SOURCE_FILES_PATH}  ${sourceFiles.rows.length} → ${sourceResult.length}  (-${sourceFiles.rows.length - sourceResult.length}), ${renamed} updated to the current owner or name`
);
await writeCsv(SOURCE_FILES_PATH, sourceFiles.header, sourceResult);
