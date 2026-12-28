import assert from 'node:assert/strict';
import { test } from 'node:test';

import type { Octokit } from 'octokit';

import { createDuplicateFinder, duplicateOfValue } from './find-duplicate-of.ts';

const realConfig = JSON.stringify({ projectName: 'site', contributors: [{ login: 'jane' }] });
const blankTemplate = JSON.stringify({ projectName: '', contributors: [] });

/** A request the fake client received. */
interface Call {
  params: unknown;
  route: string;
}

/**
 * Make a fake octokit whose blob request returns the given text, and record its requests.
 *
 * @param result - The blob's text, or an error to throw.
 * @param encoding - The encoding the API reports.
 * @returns The fake client and the requests it received.
 */
function fakeOctokit(
  result: Error | string,
  encoding = 'base64',
): { calls: Call[]; octokit: Octokit } {
  const calls: Call[] = [];
  const octokit = {
    request: (route: string, params: unknown) => {
      calls.push({ route, params });
      if (result instanceof Error) return Promise.reject(result);
      const content = encoding === 'base64' ? Buffer.from(result).toString('base64') : result;
      return Promise.resolve({ data: { content, encoding } });
    },
  };
  return { calls, octokit: octokit as unknown as Octokit };
}

/**
 * Make a logger that records warnings.
 *
 * @returns The fake logger.
 */
function fakeLogger(): { warn: (obj: object, msg: string) => void; warnings: string[] } {
  const warnings: string[] = [];
  return {
    warn: (_obj, msg) => {
      warnings.push(msg);
    },
    warnings,
  };
}

const known = [
  { repoId: '1', owner: 'jane', repo: 'site', path: '.all-contributorsrc', lastFileSha: 'aaa' },
  { repoId: '2', owner: 'joe', repo: 'docs', path: 'docs/.all-contributorsrc', lastFileSha: 'aaa' },
  { repoId: '3', owner: 'kim', repo: 'app', path: '.all-contributorsrc', lastFileSha: '' },
];
const newFile = { repoId: '9', owner: 'copier', repo: 'clone', path: '.all-contributorsrc' };

test('duplicate_of is repo_id/path', () => {
  assert.equal(
    duplicateOfValue({ repoId: '123', path: 'a/.all-contributorsrc' }),
    '123/a/.all-contributorsrc',
  );
});

test('a new file in another repo with a known SHA and a real config is a copy of the first known file', async () => {
  const { calls, octokit } = fakeOctokit(realConfig);
  const finder = createDuplicateFinder(octokit, fakeLogger(), known);
  assert.equal(await finder.findDuplicateOf(newFile, 'aaa'), '1/.all-contributorsrc');
  assert.deepEqual(calls, [
    {
      route: 'GET /repos/{owner}/{repo}/git/blobs/{file_sha}',
      params: { owner: 'copier', repo: 'clone', file_sha: 'aaa' },
    },
  ]);
});

test("a new file with a new SHA, or no SHA, isn't a copy, and nothing is fetched", async () => {
  const { calls, octokit } = fakeOctokit(realConfig);
  const finder = createDuplicateFinder(octokit, fakeLogger(), known);
  assert.equal(await finder.findDuplicateOf(newFile, 'bbb'), null);
  assert.equal(await finder.findDuplicateOf(newFile, undefined), null);
  assert.equal(calls.length, 0);
});

test("a file moved within the same repo isn't a copy", async () => {
  const { calls, octokit } = fakeOctokit(realConfig);
  const finder = createDuplicateFinder(octokit, fakeLogger(), known);
  const moved = { repoId: '2', owner: 'joe', repo: 'docs', path: '.all-contributorsrc' };
  assert.equal(await finder.findDuplicateOf(moved, 'aaa'), null);
  assert.equal(calls.length, 0);
});

test("a repo deleted and recreated under the same name isn't a copy of its old self", async () => {
  const finder = createDuplicateFinder(fakeOctokit(realConfig).octokit, fakeLogger(), known);
  const recreated = { repoId: '42', owner: 'Jane', repo: 'Site', path: '.all-contributorsrc' };
  assert.equal(await finder.findDuplicateOf(recreated, 'aaa'), null);
});

test("a blank template or invalid JSON with a known SHA isn't a copy", async () => {
  const blank = createDuplicateFinder(fakeOctokit(blankTemplate).octokit, fakeLogger(), known);
  assert.equal(await blank.findDuplicateOf(newFile, 'aaa'), null);
  const broken = createDuplicateFinder(
    fakeOctokit('{"projectName": "site",}').octokit,
    fakeLogger(),
    known,
  );
  assert.equal(await broken.findDuplicateOf(newFile, 'aaa'), null);
});

test("content that isn't base64-encoded is read as text", async () => {
  const finder = createDuplicateFinder(
    fakeOctokit(realConfig, 'utf-8').octokit,
    fakeLogger(),
    known,
  );
  assert.equal(await finder.findDuplicateOf(newFile, 'aaa'), '1/.all-contributorsrc');
});

test("each SHA's content is fetched once per run", async () => {
  const { calls, octokit } = fakeOctokit(realConfig);
  const finder = createDuplicateFinder(octokit, fakeLogger(), known);
  await finder.findDuplicateOf(newFile, 'aaa');
  await finder.findDuplicateOf({ ...newFile, repoId: '10', repo: 'clone2' }, 'aaa');
  assert.equal(calls.length, 1);
});

test("a file whose content can't be fetched isn't a copy, and a warning is logged", async () => {
  const logger = fakeLogger();
  const finder = createDuplicateFinder(fakeOctokit(new Error('Not Found')).octokit, logger, known);
  assert.equal(await finder.findDuplicateOf(newFile, 'aaa'), null);
  assert.equal(logger.warnings.length, 1);
});

test('a file added during the run is the original for later copies', async () => {
  const finder = createDuplicateFinder(fakeOctokit(realConfig).octokit, fakeLogger(), known);
  const first = { repoId: '20', owner: 'amy', repo: 'new', path: '.all-contributorsrc' };
  assert.equal(await finder.findDuplicateOf(first, 'ccc'), null);
  finder.add(first, 'ccc');
  assert.equal(await finder.findDuplicateOf(newFile, 'ccc'), '20/.all-contributorsrc');
});
