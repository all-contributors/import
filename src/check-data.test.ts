import assert from 'node:assert/strict';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test, type TestContext } from 'node:test';

import { checkData } from './check-data.ts';
import { REMOVED_FILES_COLUMNS, SOURCE_FILES_COLUMNS } from './constants.ts';

const SHA = 'a'.repeat(40);
const SOURCE_HEADER = SOURCE_FILES_COLUMNS.join(',') + '\n';
const REMOVED_HEADER = REMOVED_FILES_COLUMNS.join(',') + '\n';

const JANE = `1,jane,100,site,.all-contributorsrc,,,${SHA},\n`;
/** A deleted repo, removed before we saved its SHA. */
const JOE_REMOVED = '2,joe,200,gone,.all-contributorsrc,,,,,2026-12-25T00:00:00Z,deleted,\n';

/**
 * Check two temporary CSVs, deleted after the test.
 *
 * @param t - The test's context.
 * @param sourceFiles - The contents of source-files.csv.
 * @param removedFiles - The contents of removed-files.csv.
 * @returns The problems found, with the temporary folder left out.
 */
async function check(
  t: TestContext,
  sourceFiles: string,
  removedFiles = REMOVED_HEADER + JOE_REMOVED,
): Promise<string[]> {
  const dir = await mkdtemp(join(tmpdir(), 'check-data-test-'));
  t.after(() => rm(dir, { recursive: true }));
  const paths = {
    removedFiles: join(dir, 'removed-files.csv'),
    sourceFiles: join(dir, 'source-files.csv'),
  };
  await writeFile(paths.sourceFiles, sourceFiles);
  await writeFile(paths.removedFiles, removedFiles);
  return (await checkData(paths)).map((problem) => problem.replaceAll(join(dir, '/'), ''));
}

test('good data has no problems, even if a removed file has no SHA', async (t) => {
  assert.deepEqual(await check(t, SOURCE_HEADER + JANE), []);
});

test('the same path in two repos is not a repeat', async (t) => {
  const amy = JANE.replace('1,jane,100', '3,amy,300');
  assert.deepEqual(await check(t, SOURCE_HEADER + JANE + amy), []);
});

test('a config file listed twice is a problem, even if the repo was renamed', async (t) => {
  const renamed = JANE.replace('site', 'new-site');
  assert.deepEqual(await check(t, SOURCE_HEADER + JANE + renamed), [
    'jane/new-site .all-contributorsrc (repo_id 100) is listed twice in source-files.csv',
  ]);
});

test('a config file in both CSVs is a problem', async (t) => {
  const joe = `2,joe,200,gone,.all-contributorsrc,,,${SHA},\n`;
  assert.deepEqual(await check(t, SOURCE_HEADER + JANE + joe), [
    'joe/gone .all-contributorsrc (repo_id 200) is in both source-files.csv and removed-files.csv',
  ]);
});

test('missing or invalid values in source-files.csv are a problem', async (t) => {
  const bad = '3,amy,undefined,app,,,,,\n';
  assert.deepEqual(await check(t, SOURCE_HEADER + JANE + bad), [
    "amy/app  (repo_id undefined) in source-files.csv: repoId must be a number, path can't be blank, lastFileSha must be a Git hash",
  ]);
});

test('a value in the wrong format in an optional column is a problem', async (t) => {
  const badDate = `3,amy,300,app,.all-contributorsrc,,,${SHA},yesterday\n`;
  const [problem, ...others] = await check(t, SOURCE_HEADER + JANE + badDate);
  assert.match(problem, /^amy\/app .*: createdAt must be a date and time/);
  assert.deepEqual(others, []);
});

test('a missing line break at the end is a problem', async (t) => {
  assert.deepEqual(await check(t, SOURCE_HEADER + JANE.trimEnd()), [
    "source-files.csv doesn't end with a line break",
  ]);
});

test('a wrong header and a short row are both reported', async (t) => {
  const problems = await check(t, 'id,path\n1,a\n', REMOVED_HEADER + '2,joe,200\n');
  assert.equal(problems.length, 2);
  assert.match(problems[0], /^source-files\.csv has the wrong columns/);
  assert.match(problems[1], /^removed-files\.csv data row 1 has 3 columns, not 12/);
});
