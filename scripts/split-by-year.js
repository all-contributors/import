// @ts-check

/**
 * One-time script: split data/endorsements.csv into one file per year.
 *
 *     node scripts/split-by-year.js
 *
 * - The original data lived in data/endorsements.csv but was over 100mb
 * - this script breaks the data up into annual csv files for smaller file size
 * - Puts each row in data/contributions/YYYY.csv, where YYYY is the year
 *   of `created_at`. `created_at` is UTC (it ends in `Z`), so the first
 *   four characters are the UTC year.
 * - Every output file starts with the same header as the input.
 * - Rows keep their original order within each year. The input isn't sorted
 *   by `created_at`, so the script doesn't assume it is.
 * - Rows are copied unchanged, `seq` included.
 * - Stops with an error if a row has the wrong number of columns or a
 *   `created_at` that doesn't start with a year, or if the output
 *   folder already exists.
 * - At the end, checks that the row counts add up to the input's row count.
 *
 * It does not delete data/endorsements.csv. Remove it with `git rm` once
 * the output looks right.
 * NOTE: the 2024 year is not complete. and there may be an issue with 2023 as the file size is big compared to others
 */

import { createReadStream, createWriteStream, existsSync } from "node:fs";
import { mkdir } from "node:fs/promises";
import { once } from "node:events";
import { createInterface } from "node:readline";

import { ENDORSEMENTS_COLUMNS, ENDORSEMENTS_PATH } from "../lib/constants.js";

const OUTPUT_DIR = "data/contributions";
const CREATED_AT_INDEX = ENDORSEMENTS_COLUMNS.indexOf("created_at");
const YEAR_PATTERN = /^(\d{4})-\d{2}-\d{2}T/;

if (existsSync(OUTPUT_DIR)) {
  console.error(`${OUTPUT_DIR} already exists. Remove it first.`);
  process.exit(1);
}
await mkdir(OUTPUT_DIR, { recursive: true });

const lines = createInterface({
  input: createReadStream(ENDORSEMENTS_PATH),
  crlfDelay: Infinity,
});

/** @type {Map<string, {stream: import("node:fs").WriteStream, rows: number}>} */
const files = new Map();
let header = "";
let lineNumber = 0;
let inputRows = 0;

for await (const line of lines) {
  lineNumber++;

  if (lineNumber === 1) {
    header = line;
    if (header !== ENDORSEMENTS_COLUMNS.join(",")) {
      throw new Error(`Unexpected header: ${header}`);
    }
    continue;
  }

  if (line === "") continue;

  const fields = line.split(",");
  if (fields.length !== ENDORSEMENTS_COLUMNS.length) {
    throw new Error(
      `Line ${lineNumber}: expected ${ENDORSEMENTS_COLUMNS.length} columns, got ${fields.length}`
    );
  }

  const match = YEAR_PATTERN.exec(fields[CREATED_AT_INDEX]);
  if (!match) {
    throw new Error(
      `Line ${lineNumber}: bad created_at "${fields[CREATED_AT_INDEX]}"`
    );
  }
  const year = match[1];

  let file = files.get(year);
  if (!file) {
    const stream = createWriteStream(`${OUTPUT_DIR}/${year}.csv`);
    stream.write(header + "\n");
    file = { stream, rows: 0 };
    files.set(year, file);
  }

  // respect backpressure so we don't buffer the whole file in memory
  if (!file.stream.write(line + "\n")) {
    await once(file.stream, "drain");
  }
  file.rows++;
  inputRows++;
}

await Promise.all(
  [...files.values()].map(({ stream }) => {
    stream.end();
    return once(stream, "finish");
  })
);

const years = [...files.keys()].sort();
let outputRows = 0;
for (const year of years) {
  const { rows } = /** @type {{rows: number}} */ (files.get(year));
  outputRows += rows;
  console.log(`${OUTPUT_DIR}/${year}.csv  ${rows} rows`);
}
console.log(`total  ${outputRows} rows (input ${inputRows})`);

if (outputRows !== inputRows) {
  console.error("Row counts don't match.");
  process.exit(1);
}
