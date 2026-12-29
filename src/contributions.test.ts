import { mkdtemp, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { describe, expect, it, onTestFinished } from 'vitest';

import type { DatabaseColumns } from '../index.js';
import { ENDORSEMENTS_COLUMNS } from './constants.ts';
import { appendContributions, readContributions } from './contributions.ts';
import { readCsv } from './csv.ts';

const CREDIT: DatabaseColumns = {
  owner_id: 1,
  owner_login: 'jane',
  repo_id: 100,
  repo_name: 'site',
  creator_user_id: 1,
  creator_user_login: 'jane',
  recipient_user_id: 2,
  recipient_user_login: 'joe',
  type: 'code',
  created_at: '2023-05-01T00:00:00Z',
  source_context_url: 'https://github.com/jane/site/pull/1',
};

/**
 * Create a temporary folder, deleted after the test.
 *
 * @param files - The files to put in it: each name and its contents.
 * @returns The folder's path.
 */
async function createDir(files: Record<string, string> = {}): Promise<string> {
  const dir = await mkdtemp(join(tmpdir(), 'contributions-test-'));
  onTestFinished(() => rm(dir, { recursive: true }));
  for (const [name, text] of Object.entries(files)) {
    await writeFile(join(dir, name), text);
  }
  return dir;
}

/**
 * Make the contents of a yearly file with one credit, blank except for its row number.
 *
 * @param seq - The credit's row number.
 * @returns The CSV text, with a header row.
 */
function yearFile(seq: number): string {
  const blanks = ','.repeat(ENDORSEMENTS_COLUMNS.length - 1);
  return `${ENDORSEMENTS_COLUMNS.join(',')}\n${String(seq)}${blanks}\n`;
}

describe(readContributions, () => {
  it('throws when there are no yearly files', async () => {
    const dir = await createDir();
    await expect(readContributions(dir)).rejects.toThrow(/has no yearly files/);
  });

  it('reads the yearly files, oldest first, and ignores other files', async () => {
    const dir = await createDir({
      '2024.csv': yearFile(2),
      '2023.csv': yearFile(1),
      'notes.csv': 'not a yearly file',
    });

    const contributions = await readContributions(dir);
    expect(contributions.map((contribution) => contribution.seq)).toEqual(['1', '2']);
  });
});

describe(appendContributions, () => {
  it('adds each credit to the file for its year, and continues the row numbers', async () => {
    const dir = await createDir({ '2023.csv': yearFile(5) });
    const newCredits = [CREDIT, { ...CREDIT, created_at: '2026-01-02T00:00:00Z' }];

    expect(await appendContributions(dir, newCredits, 5)).toBe(7);

    const credits2023 = await readCsv(join(dir, '2023.csv'), ENDORSEMENTS_COLUMNS);
    const credits2026 = await readCsv(join(dir, '2026.csv'), ENDORSEMENTS_COLUMNS);
    expect(credits2023.map((credit) => credit.seq)).toEqual(['5', '6']);
    expect(credits2026.map((credit) => credit.seq)).toEqual(['7']);
  });

  it('saves nothing when a credit has no valid date', async () => {
    const dir = await createDir();
    const newCredits = [CREDIT, { ...CREDIT, created_at: '' }];

    await expect(appendContributions(dir, newCredits, 0)).rejects.toThrow(/no valid created_at/);
    expect(await readdir(dir)).toEqual([]);
  });
});
