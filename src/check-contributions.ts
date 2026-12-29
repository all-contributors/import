import { join } from 'node:path';

import { ENDORSEMENTS_COLUMNS } from './constants.ts';
import { listYearFiles } from './contributions.ts';
import { readCsv } from './csv.ts';
import { endorsementToUniqueKey } from './endorsement-to-unique-key.js';

/**
 * Check the yearly files for mistakes.
 *
 * Checks that:
 * - each row number (`seq`) is used once, across all the files
 * - each credit is listed once, across all the files
 * - each credit is in the file for the year in its `created_at`
 *
 * @param dir - The folder with the yearly files, such as "data/contributions".
 * @returns One message per problem. Empty when the data is fine.
 * @throws When there are no yearly files, or one is empty or has the wrong columns.
 * @example
 * const problems = await checkContributions('data/contributions');
 * if (problems.length > 0) console.error(problems.join('\n'));
 */
export async function checkContributions(dir: string): Promise<string[]> {
  const problems: string[] = [];
  const seqs = new Set<string>();
  const credits = new Set<string>();

  for (const name of await listYearFiles(dir)) {
    const year = name.replace('.csv', '');

    for (const row of await readCsv(join(dir, name), ENDORSEMENTS_COLUMNS)) {
      const credit = endorsementToUniqueKey(row);
      if (seqs.has(row.seq)) problems.push(`${name}: row number ${row.seq} is used twice`);
      if (credits.has(credit)) problems.push(`${name}: row ${row.seq} repeats a credit`);
      if (!row.created_at.startsWith(`${year}-`)) {
        problems.push(`${name}: row ${row.seq} is from another year (${row.created_at})`);
      }
      seqs.add(row.seq);
      credits.add(credit);
    }
  }

  return problems;
}
