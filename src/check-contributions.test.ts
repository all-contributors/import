import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { describe, expect, it, onTestFinished } from 'vitest';

import { checkContributions } from './check-contributions.ts';
import { ENDORSEMENTS_COLUMNS } from './constants.ts';

const HEADER = ENDORSEMENTS_COLUMNS.join(',') + '\n';
/** Jane credits joe for code. */
const CODE_2023 = '1,1,jane,100,site,1,jane,2,joe,code,2023-05-01T00:00:00Z,\n';
/** Jane credits joe for docs. */
const DOC_2024 = '5,1,jane,100,site,1,jane,2,joe,doc,2024-05-01T00:00:00Z,\n';

/**
 * Check two temporary yearly files, deleted after the test.
 *
 * @param rows2023 - The rows in 2023.csv.
 * @param rows2024 - The rows in 2024.csv.
 * @returns The problems found.
 */
async function check(rows2023: string, rows2024: string): Promise<string[]> {
  const dir = await mkdtemp(join(tmpdir(), 'check-contributions-test-'));
  onTestFinished(() => rm(dir, { recursive: true }));
  await writeFile(join(dir, '2023.csv'), HEADER + rows2023);
  await writeFile(join(dir, '2024.csv'), HEADER + rows2024);
  return checkContributions(dir);
}

describe(checkContributions, () => {
  it('finds no problems in good data, even with gaps in the row numbers', async () => {
    expect(await check(CODE_2023, DOC_2024)).toEqual([]);
  });

  it('reports a row number used in two files', async () => {
    const sameSeq = DOC_2024.replace('5,', '1,');
    expect(await check(CODE_2023, sameSeq)).toEqual(['2024.csv: row number 1 is used twice']);
  });

  it('reports a credit listed in two files', async () => {
    const sameCredit = DOC_2024.replace('doc', 'code');
    expect(await check(CODE_2023, sameCredit)).toEqual(['2024.csv: row 5 repeats a credit']);
  });

  it('reports a credit in the file for another year', async () => {
    const wrongYear = DOC_2024.replace('2024', '2022');
    expect(await check(CODE_2023, wrongYear)).toEqual([
      '2024.csv: row 5 is from another year (2022-05-01T00:00:00Z)',
    ]);
  });
});
