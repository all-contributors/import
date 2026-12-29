import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import type { Octokit } from 'octokit';
import pino from 'pino';

import { findRepositoryFileEndorsements } from './find-repository-file-endorsements.js';
import type { SourceFile } from './source-file.ts';

const silent = pino({ level: 'silent' });

/**
 * Make a fake client for a repo with one commit.
 *
 * @param files - Each config file's URL path in the repo, and the login it credits for code.
 * @returns The fake client.
 */
function fakeOctokit(files: Record<string, string>): Octokit {
  const commit = {
    associatedPullRequests: { nodes: [] },
    author: { user: { databaseId: 1, login: 'jane' } },
    committedDate: '2026-01-02T00:00:00Z',
    oid: 'abc',
    url: 'https://github.com/jane/site/commit/abc',
  };
  const history = { nodes: [commit] };
  const repository = { defaultBranchRef: { name: 'main', target: { history } } };

  // looks up the ID of the one person in the file
  const graphql = (query: string) => {
    const login = /login:"(.+?)"/.exec(query)?.[1];
    return Promise.resolve({ user0: { databaseId: 2, login } });
  };
  graphql.paginate = () => Promise.resolve({ repository });

  const request = (route: string) => {
    if (route.includes('/commits/')) return Promise.resolve({ data: { files: [] } });
    if (route.includes('/contents/')) return Promise.resolve({ data: { sha: 'def' } });
    const login = files[route.replace('https://raw.githubusercontent.com/jane/site/abc/', '')];
    if (!login) return Promise.reject(Object.assign(new Error('Not Found'), { status: 404 }));
    return Promise.resolve({
      data: JSON.stringify({ contributors: [{ contributions: ['code'], login }] }),
    });
  };
  return { graphql, request } as unknown as Octokit;
}

/**
 * Find who gets credit in one config file.
 *
 * @param octokit - The fake client.
 * @param path - The config file's path.
 * @returns The logins that get credit.
 */
async function findLogins(octokit: Octokit, path: string): Promise<string[]> {
  const state = {
    knownEndorsements: new Set<string>(),
    knownSourceFiles: {},
    numEndorsements: 0,
    userIdByLogin: {},
  };
  const sourceFile: SourceFile = {
    createdAt: null,
    lastCommitSha: null,
    lastFileSha: 'def',
    lastUpdatedAt: null,
    owner: 'jane',
    ownerId: '1',
    path,
    repo: 'site',
    repoId: '100',
  };
  const result = await findRepositoryFileEndorsements(octokit, silent, state, sourceFile);
  return result?.endorsements.map((credit) => credit.recipient_user_login) ?? [];
}

describe('findRepositoryFileEndorsements', () => {
  it('reads a config file in a subfolder, not the one in the top folder', async () => {
    const octokit = fakeOctokit({
      '.all-contributorsrc': 'top-folder-person',
      'docs/.all-contributorsrc': 'docs-person',
    });

    assert.deepEqual(await findLogins(octokit, 'docs/.all-contributorsrc'), ['docs-person']);
  });

  it('reads a config file in a folder with special characters in its name', async () => {
    const octokit = fakeOctokit({
      '%7B%7Bproject%7D%7D/.all-contributorsrc': 'template-person',
    });

    assert.deepEqual(await findLogins(octokit, '{{project}}/.all-contributorsrc'), [
      'template-person',
    ]);
  });
});
