import { access, appendFile, readdir } from 'node:fs/promises';
import { join } from 'node:path';

import type { DatabaseColumns } from '../index.js';
import { ENDORSEMENTS_COLUMNS } from './constants.ts';
import { formatCsvRow, readCsv } from './csv.ts';
import type { CsvRecord } from './csv.ts';

/**
 * List the yearly files, oldest year first.
 *
 * Each file is named `YYYY.csv`. Files with other names are ignored.
 *
 * @param dir - The folder with the yearly files, such as "data/contributions".
 * @returns The file names, such as "2016.csv".
 * @throws When there are no yearly files.
 */
export async function listYearFiles(dir: string): Promise<string[]> {
  const yearFiles = (await readdir(dir)).filter((name) => /^\d{4}\.csv$/.test(name)).sort();

  // no files means something is wrong: carrying on would add every credit again
  if (yearFiles.length === 0) {
    throw new Error(`${dir} has no yearly files. Restore them from git before running again.`);
  }
  return yearFiles;
}

/**
 * Read every credit from the yearly files, oldest year first.
 *
 * @param dir - The folder with the yearly files, such as "data/contributions".
 * @returns One record per credit, by column name.
 * @throws When there are no yearly files, or one is empty or has the wrong columns.
 * @example
 * const contributions = await readContributions('data/contributions');
 */
export async function readContributions(dir: string): Promise<CsvRecord[]> {
  const contributions: CsvRecord[][] = [];
  for (const name of await listYearFiles(dir)) {
    contributions.push(await readCsv(join(dir, name), ENDORSEMENTS_COLUMNS));
  }
  return contributions.flat();
}

/**
 * Add credits to the yearly files, each to the file for the year in its `created_at`.
 *
 * Creates a year's file, with a header row, if it doesn't exist yet.
 *
 * @param dir - The folder with the yearly files, such as "data/contributions".
 * @param contributions - The credits to add.
 * @param lastSeq - The highest row number (`seq`) in use. New rows continue from it.
 * @returns The highest row number after adding the credits.
 * @throws When a credit's `created_at` doesn't start with a year. Nothing is saved.
 * @example
 * lastSeq = await appendContributions('data/contributions', newCredits, lastSeq);
 */
export async function appendContributions(
  dir: string,
  contributions: DatabaseColumns[],
  lastSeq: number,
): Promise<number> {
  const rowsByYear: Record<string, string> = {};
  let seq = lastSeq;

  for (const contribution of contributions) {
    const year = /^\d{4}/.exec(contribution.created_at)?.[0];
    if (!year) throw new Error(`Credit has no valid created_at: ${JSON.stringify(contribution)}`);

    seq += 1;
    const values: Record<string, number | string> = { ...contribution, seq };
    const row = formatCsvRow(ENDORSEMENTS_COLUMNS.map((column) => String(values[column] ?? '')));
    rowsByYear[year] = (rowsByYear[year] ?? '') + row;
  }

  for (const [year, rows] of Object.entries(rowsByYear)) {
    const path = join(dir, `${year}.csv`);
    const exists = await access(path).then(
      () => true,
      () => false,
    );
    await appendFile(path, (exists ? '' : formatCsvRow(ENDORSEMENTS_COLUMNS)) + rows);
  }

  return seq;
}
