import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { describe, expect, it, onTestFinished } from 'vitest';

import { formatCsvRow, parseCsv, readCsv } from './csv.ts';

const COLUMNS = ['repo_id', 'path'];

/**
 * Write a temporary CSV file, deleted after the test.
 *
 * @param text - The file's contents.
 * @returns The file's path.
 */
async function createCsvFile(text: string): Promise<string> {
  const dir = await mkdtemp(join(tmpdir(), 'csv-test-'));
  onTestFinished(() => rm(dir, { recursive: true }));
  const path = join(dir, 'files.csv');
  await writeFile(path, text);
  return path;
}

describe(formatCsvRow, () => {
  it('writes commas, quotes and line breaks so they are read back the same', () => {
    const values = ['1', 'a,b/.all-contributorsrc', 'say "hi"', 'two\nlines', ''];
    expect(parseCsv(formatCsvRow(values))).toEqual([values]);
  });

  it("doesn't quote values that don't need it", () => {
    expect(formatCsvRow(['1', 'docs/a b.json', ''])).toBe('1,docs/a b.json,\n');
  });
});

describe(parseCsv, () => {
  it('ignores Windows line endings and blank lines', () => {
    expect(parseCsv('a,b\r\n\r\n1,2\r\n')).toEqual([
      ['a', 'b'],
      ['1', '2'],
    ]);
  });
});

describe(readCsv, () => {
  it('returns rows by column name', async () => {
    const path = await createCsvFile('repo_id,path\n1,"a,b/file"\n');
    expect(await readCsv(path, COLUMNS)).toEqual([{ path: 'a,b/file', repo_id: '1' }]);
  });

  it('throws when the file is missing', async () => {
    await expect(readCsv('does-not-exist.csv', COLUMNS)).rejects.toMatchObject({ code: 'ENOENT' });
  });

  it('throws when the file is empty or has only a header', async () => {
    await expect(readCsv(await createCsvFile(''), COLUMNS)).rejects.toThrow(/is empty/);
    await expect(readCsv(await createCsvFile('repo_id,path\n'), COLUMNS)).rejects.toThrow(
      /is empty/,
    );
  });

  it('throws when the header is wrong', async () => {
    const path = await createCsvFile('path,repo_id\nx,1\n');
    await expect(readCsv(path, COLUMNS)).rejects.toThrow(/wrong columns/);
  });

  it('names the row that has too many columns', async () => {
    const path = await createCsvFile('repo_id,path\n1,ok\n2,a,b/file\n');
    await expect(readCsv(path, COLUMNS)).rejects.toThrow(/data row 2 has 3 columns, not 2/);
  });
});
