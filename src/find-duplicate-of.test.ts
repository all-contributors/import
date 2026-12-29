import type { Octokit } from 'octokit';
import { describe, expect, it } from 'vitest';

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

describe(duplicateOfValue, () => {
  it('returns repo_id/path', () => {
    expect(duplicateOfValue({ repoId: '123', path: 'a/.all-contributorsrc' })).toBe(
      '123/a/.all-contributorsrc',
    );
  });
});

describe(createDuplicateFinder, () => {
  it('finds that a new file in another repo with a known SHA and a real config is a copy of the first known file', async () => {
    const { calls, octokit } = fakeOctokit(realConfig);
    const finder = createDuplicateFinder(octokit, fakeLogger(), known);
    expect(await finder.findDuplicateOf(newFile, 'aaa')).toBe('1/.all-contributorsrc');
    expect(calls).toEqual([
      {
        route: 'GET /repos/{owner}/{repo}/git/blobs/{file_sha}',
        params: { owner: 'copier', repo: 'clone', file_sha: 'aaa' },
      },
    ]);
  });

  it("doesn't count a new file with a new SHA, or no SHA, as a copy, and fetches nothing", async () => {
    const { calls, octokit } = fakeOctokit(realConfig);
    const finder = createDuplicateFinder(octokit, fakeLogger(), known);
    expect(await finder.findDuplicateOf(newFile, 'bbb')).toBeNull();
    expect(await finder.findDuplicateOf(newFile, undefined)).toBeNull();
    expect(calls).toHaveLength(0);
  });

  it("doesn't count a file moved within the same repo as a copy", async () => {
    const { calls, octokit } = fakeOctokit(realConfig);
    const finder = createDuplicateFinder(octokit, fakeLogger(), known);
    const moved = { repoId: '2', owner: 'joe', repo: 'docs', path: '.all-contributorsrc' };
    expect(await finder.findDuplicateOf(moved, 'aaa')).toBeNull();
    expect(calls).toHaveLength(0);
  });

  it("doesn't count a repo deleted and recreated under the same name as a copy of its old self", async () => {
    const finder = createDuplicateFinder(fakeOctokit(realConfig).octokit, fakeLogger(), known);
    const recreated = { repoId: '42', owner: 'Jane', repo: 'Site', path: '.all-contributorsrc' };
    expect(await finder.findDuplicateOf(recreated, 'aaa')).toBeNull();
  });

  it("doesn't count a blank template or invalid JSON with a known SHA as a copy", async () => {
    const blank = createDuplicateFinder(fakeOctokit(blankTemplate).octokit, fakeLogger(), known);
    expect(await blank.findDuplicateOf(newFile, 'aaa')).toBeNull();
    const broken = createDuplicateFinder(
      fakeOctokit('{"projectName": "site",}').octokit,
      fakeLogger(),
      known,
    );
    expect(await broken.findDuplicateOf(newFile, 'aaa')).toBeNull();
  });

  it("reads content that isn't base64-encoded as text", async () => {
    const finder = createDuplicateFinder(
      fakeOctokit(realConfig, 'utf-8').octokit,
      fakeLogger(),
      known,
    );
    expect(await finder.findDuplicateOf(newFile, 'aaa')).toBe('1/.all-contributorsrc');
  });

  it("fetches each SHA's content once per run", async () => {
    const { calls, octokit } = fakeOctokit(realConfig);
    const finder = createDuplicateFinder(octokit, fakeLogger(), known);
    await finder.findDuplicateOf(newFile, 'aaa');
    await finder.findDuplicateOf({ ...newFile, repoId: '10', repo: 'clone2' }, 'aaa');
    expect(calls).toHaveLength(1);
  });

  it("doesn't count a file whose content can't be fetched as a copy, and logs a warning", async () => {
    const logger = fakeLogger();
    const finder = createDuplicateFinder(
      fakeOctokit(new Error('Not Found')).octokit,
      logger,
      known,
    );
    expect(await finder.findDuplicateOf(newFile, 'aaa')).toBeNull();
    expect(logger.warnings).toHaveLength(1);
  });

  it('uses a file added during the run as the original for later copies', async () => {
    const finder = createDuplicateFinder(fakeOctokit(realConfig).octokit, fakeLogger(), known);
    const first = { repoId: '20', owner: 'amy', repo: 'new', path: '.all-contributorsrc' };
    expect(await finder.findDuplicateOf(first, 'ccc')).toBeNull();
    finder.add(first, 'ccc');
    expect(await finder.findDuplicateOf(newFile, 'ccc')).toBe('20/.all-contributorsrc');
  });
});
