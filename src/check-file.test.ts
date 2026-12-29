import type { Octokit } from 'octokit';
import pino from 'pino';
import { describe, expect, it } from 'vitest';

import { checkFile } from './check-file.ts';
import type { CheckResult } from './check-file.ts';
import { MAX_RETRY_COUNT } from './octokit.ts';
import type { SourceFile } from './source-file.ts';

/** A file we've loaded before, whose hash was "old-hash". */
const sourceFile: SourceFile = {
  createdAt: '2026-01-01T00:00:00Z',
  lastCommitSha: 'old-commit',
  lastFileSha: 'old-hash',
  lastUpdatedAt: '2026-01-02T00:00:00Z',
  owner: 'jane',
  ownerId: '1',
  path: '.all-contributorsrc',
  repo: 'site',
  repoId: '100',
};

/**
 * Make an error like the ones Octokit throws.
 *
 * @param status - The HTTP status.
 * @param retryCount - How many times Octokit retried the request.
 * @returns The error.
 */
function httpError(status: number, retryCount = 0): Error {
  return Object.assign(new Error(`HTTP ${String(status)}`), {
    request: { request: { retryCount } },
    status,
  });
}

/**
 * Make a fake client for a repo with one new commit, which credits sam for code.
 *
 * @param options - Options.
 * @param options.fileError - The error to throw when we ask for the config file.
 * @param options.fileSha - The config file's hash on GitHub.
 * @param options.repoError - The error to throw when we ask for the repo.
 * @returns The fake client.
 */
function fakeOctokit({
  fileError,
  fileSha = 'new-hash',
  repoError,
}: { fileError?: Error; fileSha?: string; repoError?: Error } = {}): Octokit {
  const commit = {
    associatedPullRequests: { nodes: [] },
    author: { user: { databaseId: 1, login: 'jane' } },
    committedDate: '2026-02-01T00:00:00Z',
    oid: 'new-commit',
    url: 'https://github.com/jane/site/commit/new-commit',
  };
  const target = { history: { nodes: [commit] } };
  const repository = { defaultBranchRef: { name: 'main', target } };
  const config = { contributors: [{ contributions: ['code'], login: 'sam' }] };

  // looks up sam's user ID
  const graphql = async () => ({ user0: { databaseId: 2, login: 'sam' } });
  graphql.paginate = async () => ({ repository });

  const request = async (route: string) => {
    if (route.includes('/contents/')) {
      if (fileError) throw fileError;
      return { data: { sha: fileSha } };
    }
    if (route === 'GET /repos/{owner}/{repo}') {
      if (repoError) throw repoError;
      return { data: {} };
    }
    if (route.includes('/commits/')) return { data: { files: [] } };
    return { data: JSON.stringify(config) };
  };

  return { graphql, request } as unknown as Octokit;
}

/**
 * Run checkFile() with a silent logger and an empty state.
 *
 * @param octokit - The fake client.
 * @param file - The file to check.
 * @returns What checkFile() found.
 */
function check(octokit: Octokit, file: SourceFile = sourceFile): Promise<CheckResult> {
  const state = {
    knownEndorsements: new Set<string>(),
    knownSourceFiles: {},
    numEndorsements: 0,
    userIdByLogin: {},
  };
  return checkFile(octokit, pino({ level: 'silent' }), state, file);
}

describe(checkFile, () => {
  it('returns unchanged when the hash is the same as last time', async () => {
    const octokit = fakeOctokit({ fileSha: 'old-hash' });

    expect(await check(octokit)).toEqual({ status: 'unchanged' });
  });

  it('returns the new credits and the updated row when the hash is different', async () => {
    expect(await check(fakeOctokit())).toEqual({
      credits: [expect.objectContaining({ recipient_user_login: 'sam', type: 'code' })],
      sourceFile: {
        ...sourceFile,
        lastCommitSha: 'new-commit',
        lastFileSha: 'new-hash',
        lastUpdatedAt: '2026-02-01T00:00:00Z',
      },
      status: 'changed',
    });
  });

  it('loads a file we never loaded before, even when the hash is the same', async () => {
    const octokit = fakeOctokit({ fileSha: 'old-hash' });
    const neverLoaded = { ...sourceFile, createdAt: null, lastCommitSha: null };

    expect(await check(octokit, neverLoaded)).toMatchObject({
      sourceFile: { createdAt: '2026-02-01T00:00:00Z', lastCommitSha: 'new-commit' },
      status: 'changed',
    });
  });

  it('returns skipped when the file name is not valid', async () => {
    const template = { ...sourceFile, path: '.all-contributorsrc.jinja' };

    expect(await check(fakeOctokit(), template)).toEqual({ status: 'skipped' });
  });

  it('returns removed when the repo is gone', async () => {
    const octokit = fakeOctokit({ fileError: httpError(404), repoError: httpError(404) });

    expect(await check(octokit)).toEqual({ reason: 'deleted', status: 'removed' });
  });

  it('returns removed when only the file is gone', async () => {
    const octokit = fakeOctokit({ fileError: httpError(404) });

    expect(await check(octokit)).toEqual({ reason: 'file-removed', status: 'removed' });
  });

  it('throws when we are still rate limited after the last retry', async () => {
    const octokit = fakeOctokit({ fileError: httpError(403, MAX_RETRY_COUNT) });

    await expect(check(octokit)).rejects.toMatchObject({ status: 403 });
  });

  it('throws on other errors', async () => {
    const octokit = fakeOctokit({ fileError: httpError(500) });

    await expect(check(octokit)).rejects.toMatchObject({ status: 500 });
  });
});
