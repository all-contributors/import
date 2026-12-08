// @ts-check

/**
 * One-time script: remove repeat contributions from data/contributions/*.csv,
 * keeping only the first time a repo lists a contributor for a specific
 * contribution type. we fixed a bug in the collector and this helps to
 * dedupe the existing data by removing created_by a a part of the key for a
 * new contributor call. (eg. if leah adds michael for docs and then felix adds michael for docs, review
 * there is a duplicate contribution for the same repo and type (docs), but with different created_by values. we want to keep only the first one.)
 *
 *     node scripts/dedupe-repeat-contributions.js [--dry-run] [year ...]
 *
 * Examples:
 *
 *     node scripts/dedupe-repeat-contributions.js --dry-run       # counts only
 *     node scripts/dedupe-repeat-contributions.js 2023            # rewrite 2023
 *     node scripts/dedupe-repeat-contributions.js                 # rewrite all
 */

import { readFile, readdir, writeFile } from "node:fs/promises";

import { ENDORSEMENTS_COLUMNS } from "../lib/constants.js";
import { endorsementToUniqueKey } from "../lib/endorsement-to-unique-key.js";

const CONTRIBUTIONS_DIR = "data/contributions";

const args = process.argv.slice(2);
const dryRun = args.includes("--dry-run");
const onlyYears = args.filter((arg) => /^\d{4}$/.test(arg));

const years = (await readdir(CONTRIBUTIONS_DIR))
  .filter((name) => /^\d{4}\.csv$/.test(name))
  .map((name) => name.slice(0, 4))
  .sort();

const unknownYears = onlyYears.filter((year) => !years.includes(year));
if (unknownYears.length > 0) {
  console.error(`No file for: ${unknownYears.join(", ")}`);
  process.exit(1);
}

const yearsToWrite = onlyYears.length > 0 ? onlyYears : years;

const columnIndex = Object.fromEntries(
  ENDORSEMENTS_COLUMNS.map((column, i) => [column, i])
);

/** Keys of contributions seen so far, across all years read */
const seen = new Set();

console.log(dryRun ? "Dry run: no files will be changed.\n" : "");
console.log("year      before     after   removed");

let totalBefore = 0;
let totalAfter = 0;

for (const year of years) {
  const path = `${CONTRIBUTIONS_DIR}/${year}.csv`;
  const [header, ...lines] = (await readFile(path, "utf8")).trim().split("\n");

  // Look at rows in date order; sort is stable, so ties keep file order
  const order = lines
    .map((line, i) => ({ i, createdAt: line.split(",")[columnIndex.created_at] }))
    .sort((a, b) => (a.createdAt < b.createdAt ? -1 : a.createdAt > b.createdAt ? 1 : 0));

  const keep = new Array(lines.length).fill(false);
  for (const { i } of order) {
    const values = lines[i].split(",");
    const key = endorsementToUniqueKey({
      // @ts-expect-error CSV values are strings
      repo_id: values[columnIndex.repo_id],
      // @ts-expect-error CSV values are strings
      recipient_user_id: values[columnIndex.recipient_user_id],
      type: values[columnIndex.type],
    });

    if (!seen.has(key)) {
      seen.add(key);
      keep[i] = true;
    }
  }

  const kept = lines.filter((_, i) => keep[i]);
  const willWrite = yearsToWrite.includes(year);

  if (willWrite) {
    totalBefore += lines.length;
    totalAfter += kept.length;
    console.log(
      `${year}  ${String(lines.length).padStart(10)}${String(kept.length).padStart(10)}${String(lines.length - kept.length).padStart(10)}`
    );
    if (!dryRun) await writeFile(path, [header, ...kept].join("\n") + "\n");
  }
}

console.log(
  `total ${String(totalBefore).padStart(10)}${String(totalAfter).padStart(10)}${String(totalBefore - totalAfter).padStart(10)}`
);
