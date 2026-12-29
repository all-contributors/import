import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { describe, expect, it, onTestFinished } from 'vitest';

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
 * @param sourceFiles - The contents of source-files.csv.
 * @param removedFiles - The contents of removed-files.csv.
 * @returns The problems found, with the temporary folder left out.
 */
async function check(
  sourceFiles: string,
  removedFiles = REMOVED_HEADER + JOE_REMOVED,
): Promise<string[]> {
  const dir = await mkdtemp(join(tmpdir(), 'check-data-test-'));
  onTestFinished(() => rm(dir, { recursive: true }));
  const paths = {
    removedFiles: join(dir, 'removed-files.csv'),
    sourceFiles: join(dir, 'source-files.csv'),
  };
  await writeFile(paths.sourceFiles, sourceFiles);
  await writeFile(paths.removedFiles, removedFiles);
  return (await checkData(paths)).map((problem) => problem.replaceAll(join(dir, '/'), ''));
}

describe(checkData, () => {
  it('finds no problems in good data, even if a removed file has no SHA', async () => {
    expect(await check(SOURCE_HEADER + JANE)).toEqual([]);
  });

  it("doesn't count the same path in two repos as a repeat", async () => {
    const amy = JANE.replace('1,jane,100', '3,amy,300');
    expect(await check(SOURCE_HEADER + JANE + amy)).toEqual([]);
  });

  it('reports a config file listed twice, even if the repo was renamed', async () => {
    const renamed = JANE.replace('site', 'new-site');
    expect(await check(SOURCE_HEADER + JANE + renamed)).toEqual([
      'jane/new-site .all-contributorsrc (repo_id 100) is listed twice in source-files.csv',
    ]);
  });

  it('reports a config file that is in both CSVs', async () => {
    const joe = `2,joe,200,gone,.all-contributorsrc,,,${SHA},\n`;
    expect(await check(SOURCE_HEADER + JANE + joe)).toEqual([
      'joe/gone .all-contributorsrc (repo_id 200) is in both source-files.csv and removed-files.csv',
    ]);
  });

  it('reports missing or invalid values in source-files.csv', async () => {
    const bad = '3,amy,undefined,app,,,,,\n';
    expect(await check(SOURCE_HEADER + JANE + bad)).toEqual([
      "amy/app  (repo_id undefined) in source-files.csv: repoId must be a number, path can't be blank, lastFileSha must be a Git hash",
    ]);
  });

  it('reports a value in the wrong format in an optional column', async () => {
    const badDate = `3,amy,300,app,.all-contributorsrc,,,${SHA},yesterday\n`;
    const [problem, ...others] = await check(SOURCE_HEADER + JANE + badDate);
    expect(problem).toMatch(/^amy\/app .*: createdAt must be a date and time/);
    expect(others).toEqual([]);
  });

  it('reports a missing line break at the end', async () => {
    expect(await check(SOURCE_HEADER + JANE.trimEnd())).toEqual([
      "source-files.csv doesn't end with a line break",
    ]);
  });

  it('reports both a wrong header and a short row', async () => {
    const problems = await check('id,path\n1,a\n', REMOVED_HEADER + '2,joe,200\n');
    expect(problems).toHaveLength(2);
    expect(problems[0]).toMatch(/^source-files\.csv has the wrong columns/);
    expect(problems[1]).toMatch(/^removed-files\.csv data row 1 has 3 columns, not 12/);
  });
});
