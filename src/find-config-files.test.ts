import { createHash } from 'node:crypto';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import type { Octokit } from 'octokit';
import pino from 'pino';
import { describe, expect, it, onTestFinished } from 'vitest';

import { REMOVED_FILES_COLUMNS, SOURCE_FILES_COLUMNS } from './constants.ts';
import { type CsvPaths, findConfigFiles } from './find-config-files.ts';
import type { CodeSearchResult } from './search-source-files.ts';

const CONFIG = '.all-contributorsrc';
const silent = pino({ level: 'silent' });

/**
 * Make a realistic Git hash.
 *
 * @param name - Any text. The same text always gives the same hash.
 * @returns A 40-character hash.
 */
function sha(name: string): string {
  return createHash('sha1').update(name).digest('hex');
}

const SOURCE_FILES =
  SOURCE_FILES_COLUMNS.join(',') +
  '\n' +
  `1,jane,100,site,.all-contributorsrc,abc,2024-01-01T00:00:00Z,${sha('site')},2020-01-01T00:00:00Z\n`;
const REMOVED_FILES =
  REMOVED_FILES_COLUMNS.join(',') +
  '\n' +
  `2,joe,200,gone,.all-contributorsrc,def,2023-01-01T00:00:00Z,${sha('gone')},2019-01-01T00:00:00Z,2026-12-25T00:00:00Z,deleted,\n`;

/**
 * Make a search result.
 *
 * @param repoId - The repo's GitHub id. The owner's id is the same.
 * @param fullName - The repo, as "owner/name".
 * @param fileSha - The file's blob hash.
 * @param path - The file's path.
 * @returns The search result.
 */
function found(repoId: number, fullName: string, fileSha: string, path = CONFIG): CodeSearchResult {
  const [login, name] = fullName.split('/');
  return { path, repository: { id: repoId, name, owner: { id: repoId, login } }, sha: fileSha };
}

/**
 * Make a fake client that finds the given files.
 *
 * Every file has one commit, on 2026-01-02, and is a real config.
 *
 * @param results - The files the search returns.
 * @returns The fake client.
 */
function fakeOctokit(results: CodeSearchResult[]): Octokit {
  const content = JSON.stringify({ contributors: [{ login: 'jane' }], projectName: 'site' });
  const history = { nodes: [{ committedDate: '2026-01-02T00:00:00Z' }], totalCount: 1 };
  const octokit = {
    graphql: (_query: string, variables: Record<string, string>) => {
      const aliases = Object.keys(variables)
        .filter((name) => name.startsWith('o'))
        .map((name) => name.replace('o', 'f'));
      const repository = { defaultBranchRef: { target: { history, oid: 'head' } } };
      return Promise.resolve(Object.fromEntries(aliases.map((alias) => [alias, repository])));
    },
    paginate: {
      // eslint-disable-next-line @typescript-eslint/require-await -- async like the real iterator
      iterator: async function* () {
        yield { data: results };
      },
    },
    request: (route: string) =>
      Promise.resolve({
        data: route.includes('/search/code')
          ? { total_count: results.length }
          : { content, encoding: 'utf-8' },
      }),
  };
  return octokit as unknown as Octokit;
}

/**
 * Write temporary CSVs for a run, deleted after the test.
 *
 * @param sourceFiles - The contents of source-files.csv.
 * @param removedFiles - The contents of removed-files.csv.
 * @returns The files' paths.
 */
async function csvPaths(
  sourceFiles = SOURCE_FILES,
  removedFiles = REMOVED_FILES,
): Promise<CsvPaths> {
  const dir = await mkdtemp(join(tmpdir(), 'find-test-'));
  onTestFinished(() => rm(dir, { recursive: true }));
  const paths = {
    removedFiles: join(dir, 'removed-files.csv'),
    sourceFiles: join(dir, 'source-files.csv'),
  };
  await writeFile(paths.sourceFiles, sourceFiles);
  await writeFile(paths.removedFiles, removedFiles);
  return paths;
}

/**
 * Get the rows a run added, checking that the existing ones didn't change.
 *
 * @param path - The CSV file.
 * @param before - Its contents before the run.
 * @returns The new lines.
 */
async function addedLines(path: string, before: string): Promise<string[]> {
  const after = await readFile(path, 'utf8');
  expect(after.startsWith(before), 'existing rows are unchanged').toBe(true);
  return after.slice(before.length).split('\n').filter(Boolean);
}

describe(findConfigFiles, () => {
  it('adds new files and copies, and skips known and removed files', async () => {
    const paths = await csvPaths();
    const octokit = fakeOctokit([
      found(100, 'jane/site', sha('edited')), // known
      found(200, 'joe/gone', sha('gone')), // removed
      found(300, 'amy/new', sha('new')), // new
      found(400, 'copier/clone', sha('site')), // copy of a known file
      found(500, 'copier/clone2', sha('new')), // copy of a file found in this run
    ]);

    const summary = await findConfigFiles(octokit, silent, paths);

    expect(summary).toEqual({
      copies: 2,
      newFiles: 1,
      skippedInvalid: 0,
      skippedKnown: 1,
      skippedRemoved: 1,
    });
    expect(await addedLines(paths.sourceFiles, SOURCE_FILES)).toEqual([
      `300,amy,300,new,.all-contributorsrc,,2026-01-02T00:00:00Z,${sha('new')},2026-01-02T00:00:00Z`,
    ]);

    const copies = await addedLines(paths.removedFiles, REMOVED_FILES);
    // removed_at is the time of the run
    expect(copies.map((line) => line.replace(/\d{4}-[\d-]+T[\d:.]+Z/, 'NOW'))).toEqual([
      `400,copier,400,clone,.all-contributorsrc,,,${sha('site')},,NOW,duplicate,100/.all-contributorsrc`,
      `500,copier,500,clone2,.all-contributorsrc,,,${sha('new')},,NOW,duplicate,300/.all-contributorsrc`,
    ]);
  });

  it('skips an invalid search result, and still adds the good ones', async () => {
    const paths = await csvPaths();
    const octokit = fakeOctokit([
      found(300, 'amy/new', sha('new')),
      found(400, 'bob/no-sha', ''),
      found(500, 'eve/no-path', sha('no-path'), ''),
      found(600, 'kim/also-new', sha('also-new')),
    ]);
    const warnings: string[] = [];
    const logger = pino({ level: 'warn' }, { write: (line: string) => warnings.push(line) });

    const summary = await findConfigFiles(octokit, logger, paths);

    expect(summary.newFiles).toBe(2);
    expect(summary.skippedInvalid).toBe(2);
    expect(warnings).toHaveLength(2);
    expect(warnings[0]).toMatch(/"repo":"no-sha".*lastFileSha must be a Git hash/);
    expect(warnings[1]).toMatch(/"repo":"no-path".*path can't be blank/);
    const added = await addedLines(paths.sourceFiles, SOURCE_FILES);
    expect(added.map((line) => line.split(',')[3])).toEqual(['new', 'also-new']);
    expect(await addedLines(paths.removedFiles, REMOVED_FILES)).toEqual([]);
  });

  it('adds nothing when run again, even for a folder name with a comma', async () => {
    const paths = await csvPaths();
    const octokit = fakeOctokit([found(300, 'amy/new', sha('new'), `a,b/${CONFIG}`)]);

    await findConfigFiles(octokit, silent, paths);
    const [line] = await addedLines(paths.sourceFiles, SOURCE_FILES);
    expect(line).toMatch(/^300,amy,300,new,"a,b\/\.all-contributorsrc",/);

    const again = await findConfigFiles(octokit, silent, paths);
    expect(again).toEqual({
      copies: 0,
      newFiles: 0,
      skippedInvalid: 0,
      skippedKnown: 1,
      skippedRemoved: 0,
    });
  });

  it('adds more new files than fit in one batch of dates', async () => {
    const paths = await csvPaths();
    const files = Array.from({ length: 120 }, (_, i) =>
      found(1000 + i, `amy/repo${String(i)}`, sha(String(i))),
    );

    await findConfigFiles(fakeOctokit(files), silent, paths);

    expect(await addedLines(paths.sourceFiles, SOURCE_FILES)).toHaveLength(120);
  });

  it('throws when a CSV is missing or empty, and writes nothing', async () => {
    const octokit = fakeOctokit([found(300, 'amy/new', sha('new'))]);

    const emptySource = await csvPaths('');
    await expect(findConfigFiles(octokit, silent, emptySource)).rejects.toThrow(/is empty/);
    expect(await readFile(emptySource.sourceFiles, 'utf8')).toBe('');

    const emptyRemoved = await csvPaths(SOURCE_FILES, '');
    await expect(findConfigFiles(octokit, silent, emptyRemoved)).rejects.toThrow(/is empty/);
    expect(await readFile(emptyRemoved.sourceFiles, 'utf8')).toBe(SOURCE_FILES);

    const missing = await csvPaths();
    await rm(missing.sourceFiles);
    await expect(findConfigFiles(octokit, silent, missing)).rejects.toMatchObject({
      code: 'ENOENT',
    });
  });
});
