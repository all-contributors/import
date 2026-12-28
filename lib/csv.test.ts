import assert from 'node:assert/strict';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test, type TestContext } from 'node:test';

import { formatCsvRow, parseCsv, readCsv } from './csv.ts';

const COLUMNS = ['repo_id', 'path'];

/**
 * Write a temporary CSV file, deleted after the test.
 *
 * @param t - The test's context.
 * @param text - The file's contents.
 * @returns The file's path.
 */
async function csvFile(t: TestContext, text: string): Promise<string> {
  const dir = await mkdtemp(join(tmpdir(), 'csv-test-'));
  t.after(() => rm(dir, { recursive: true }));
  const path = join(dir, 'files.csv');
  await writeFile(path, text);
  return path;
}

test('values with commas, quotes and line breaks are read back the same', () => {
  const values = ['1', 'a,b/.all-contributorsrc', 'say "hi"', 'two\nlines', ''];
  assert.deepEqual(parseCsv(formatCsvRow(values)), [values]);
});

test("values that don't need quotes are written as they are", () => {
  assert.equal(formatCsvRow(['1', 'docs/a b.json', '']), '1,docs/a b.json,\n');
});

test('Windows line endings and blank lines are ignored', () => {
  assert.deepEqual(parseCsv('a,b\r\n\r\n1,2\r\n'), [
    ['a', 'b'],
    ['1', '2'],
  ]);
});

test('rows are read by column name', async (t) => {
  const path = await csvFile(t, 'repo_id,path\n1,"a,b/file"\n');
  assert.deepEqual(await readCsv(path, COLUMNS), [{ path: 'a,b/file', repo_id: '1' }]);
});

test('a missing file is an error', async () => {
  await assert.rejects(readCsv('does-not-exist.csv', COLUMNS), { code: 'ENOENT' });
});

test('a file that is empty, or has only a header, is an error', async (t) => {
  await assert.rejects(readCsv(await csvFile(t, ''), COLUMNS), /is empty/);
  await assert.rejects(readCsv(await csvFile(t, 'repo_id,path\n'), COLUMNS), /is empty/);
});

test('the wrong header is an error', async (t) => {
  await assert.rejects(readCsv(await csvFile(t, 'path,repo_id\nx,1\n'), COLUMNS), /wrong columns/);
});

test('a row with too many columns is an error that names the row', async (t) => {
  const path = await csvFile(t, 'repo_id,path\n1,ok\n2,a,b/file\n');
  await assert.rejects(readCsv(path, COLUMNS), /data row 2 has 3 columns, not 2/);
});
