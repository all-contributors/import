import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test, type TestContext } from 'node:test';

import type { Octokit } from 'octokit';
import pino from 'pino';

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
 * @param t - The test's context.
 * @param sourceFiles - The contents of source-files.csv.
 * @param removedFiles - The contents of removed-files.csv.
 * @returns The files' paths.
 */
async function csvPaths(
  t: TestContext,
  sourceFiles = SOURCE_FILES,
  removedFiles = REMOVED_FILES,
): Promise<CsvPaths> {
  const dir = await mkdtemp(join(tmpdir(), 'find-test-'));
  t.after(() => rm(dir, { recursive: true }));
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
  assert.ok(after.startsWith(before), 'existing rows are unchanged');
  return after.slice(before.length).split('\n').filter(Boolean);
}

test('a full run adds new files and copies, and skips known and removed files', async (t) => {
  const paths = await csvPaths(t);
  const octokit = fakeOctokit([
    found(100, 'jane/site', sha('edited')), // known
    found(200, 'joe/gone', sha('gone')), // removed
    found(300, 'amy/new', sha('new')), // new
    found(400, 'copier/clone', sha('site')), // copy of a known file
    found(500, 'copier/clone2', sha('new')), // copy of a file found in this run
  ]);

  const summary = await findConfigFiles(octokit, silent, paths);

  assert.deepEqual(summary, {
    copies: 2,
    newFiles: 1,
    skippedInvalid: 0,
    skippedKnown: 1,
    skippedRemoved: 1,
  });
  assert.deepEqual(await addedLines(paths.sourceFiles, SOURCE_FILES), [
    `300,amy,300,new,.all-contributorsrc,,2026-01-02T00:00:00Z,${sha('new')},2026-01-02T00:00:00Z`,
  ]);

  const copies = await addedLines(paths.removedFiles, REMOVED_FILES);
  // removed_at is the time of the run
  assert.deepEqual(
    copies.map((line) => line.replace(/\d{4}-[\d-]+T[\d:.]+Z/, 'NOW')),
    [
      `400,copier,400,clone,.all-contributorsrc,,,${sha('site')},,NOW,duplicate,100/.all-contributorsrc`,
      `500,copier,500,clone2,.all-contributorsrc,,,${sha('new')},,NOW,duplicate,300/.all-contributorsrc`,
    ],
  );
});

test('an invalid search result is skipped, and the good ones are still added', async (t) => {
  const paths = await csvPaths(t);
  const octokit = fakeOctokit([
    found(300, 'amy/new', sha('new')),
    found(400, 'bob/no-sha', ''),
    found(500, 'eve/no-path', sha('no-path'), ''),
    found(600, 'kim/also-new', sha('also-new')),
  ]);
  const warnings: string[] = [];
  const logger = pino({ level: 'warn' }, { write: (line: string) => warnings.push(line) });

  const summary = await findConfigFiles(octokit, logger, paths);

  assert.equal(summary.newFiles, 2);
  assert.equal(summary.skippedInvalid, 2);
  assert.equal(warnings.length, 2);
  assert.match(warnings[0], /"repo":"no-sha".*lastFileSha must be a Git hash/);
  assert.match(warnings[1], /"repo":"no-path".*path can't be blank/);
  const added = await addedLines(paths.sourceFiles, SOURCE_FILES);
  assert.deepEqual(
    added.map((line) => line.split(',')[3]),
    ['new', 'also-new'],
  );
  assert.deepEqual(await addedLines(paths.removedFiles, REMOVED_FILES), []);
});

test('running again adds nothing, even for a folder name with a comma', async (t) => {
  const paths = await csvPaths(t);
  const octokit = fakeOctokit([found(300, 'amy/new', sha('new'), `a,b/${CONFIG}`)]);

  await findConfigFiles(octokit, silent, paths);
  const [line] = await addedLines(paths.sourceFiles, SOURCE_FILES);
  assert.match(line, /^300,amy,300,new,"a,b\/\.all-contributorsrc",/);

  const again = await findConfigFiles(octokit, silent, paths);
  assert.deepEqual(again, {
    copies: 0,
    newFiles: 0,
    skippedInvalid: 0,
    skippedKnown: 1,
    skippedRemoved: 0,
  });
});

test('more new files than fit in one batch of dates are all added', async (t) => {
  const paths = await csvPaths(t);
  const files = Array.from({ length: 120 }, (_, i) =>
    found(1000 + i, `amy/repo${String(i)}`, sha(String(i))),
  );

  await findConfigFiles(fakeOctokit(files), silent, paths);

  assert.equal((await addedLines(paths.sourceFiles, SOURCE_FILES)).length, 120);
});

test('a missing or empty CSV stops the run, and nothing is written', async (t) => {
  const octokit = fakeOctokit([found(300, 'amy/new', sha('new'))]);

  const emptySource = await csvPaths(t, '');
  await assert.rejects(findConfigFiles(octokit, silent, emptySource), /is empty/);
  assert.equal(await readFile(emptySource.sourceFiles, 'utf8'), '');

  const emptyRemoved = await csvPaths(t, SOURCE_FILES, '');
  await assert.rejects(findConfigFiles(octokit, silent, emptyRemoved), /is empty/);
  assert.equal(await readFile(emptyRemoved.sourceFiles, 'utf8'), SOURCE_FILES);

  const missing = await csvPaths(t);
  await rm(missing.sourceFiles);
  await assert.rejects(findConfigFiles(octokit, silent, missing), { code: 'ENOENT' });
});
