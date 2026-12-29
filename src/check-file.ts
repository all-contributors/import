import type { Octokit } from 'octokit';
import type { Logger } from 'pino';

import type { DatabaseColumns, State } from '../index.js';
import { findRepositoryFileEndorsements } from './find-repository-file-endorsements.js';
import { getRemovedReason } from './get-removed-reason.js';
import { MAX_RETRY_COUNT } from './octokit.ts';
import type { SourceFile } from './source-file.ts';

/** What we found when we checked a config file. */
export type CheckResult =
  | { status: 'unchanged' }
  | { status: 'skipped' }
  | { status: 'changed'; credits: DatabaseColumns[]; sourceFile: SourceFile }
  | { status: 'removed'; reason: 'deleted' | 'blocked' | 'file-removed' };

/**
 * Get a config file's current Git blob hash from GitHub.
 *
 * @param octokit - An authenticated client.
 * @param log - Where to log progress.
 * @param sourceFile - The file to look up.
 * @returns The hash, or undefined if we can't get to the file.
 * @throws If GitHub returns any other error, such as a rate limit.
 */
async function fetchFileSha(
  octokit: Octokit,
  log: Logger,
  sourceFile: SourceFile,
): Promise<string | undefined> {
  // GET (not HEAD) so the response body has the file's blob `sha`
  const response = await octokit
    .request('GET /repos/{owner}/{repo}/contents/{path}', {
      owner: sourceFile.owner,
      repo: sourceFile.repo,
      path: sourceFile.path,
    })
    .catch((error) => {
      if (error.status === 404) {
        return;
      }

      // https://github.com/all-contributors/import/issues/25
      if (error.status === 403 && error.request.request.retryCount !== MAX_RETRY_COUNT) {
        log.warn(
          `403 error that is not rate limiting. See https://github.com/all-contributors/import/issues/25. Ignoring.`,
        );
        return;
      }

      throw error;
    });

  // @ts-expect-error - a file path returns one object, not a directory list
  return response?.data.sha;
}

/**
 * Check one config file on GitHub. Never changes anything in `data/`.
 *
 * @param octokit - An authenticated client.
 * @param log - Where to log progress.
 * @param state - What this run has looked up so far, such as user IDs.
 * @param sourceFile - The file to check.
 * @returns What we found.
 * @throws If GitHub returns an error that doesn't mean the file is gone.
 */
export async function checkFile(
  octokit: Octokit,
  log: Logger,
  state: State,
  sourceFile: SourceFile,
): Promise<CheckResult> {
  const fileSha = await fetchFileSha(octokit, log, sourceFile);

  if (!fileSha) {
    const reason = await getRemovedReason(octokit, sourceFile);
    return { status: 'removed', reason };
  }

  // A file with no last_commit_sha was added by the Find workflow and its
  // history was never loaded. Otherwise compare its Git blob hash with the
  // one saved last time.
  const hasChanges = !sourceFile.lastCommitSha || fileSha !== sourceFile.lastFileSha;

  if (!hasChanges) {
    log.info(`No new changes found`);
    return { status: 'unchanged' };
  }
  const result = await findRepositoryFileEndorsements(octokit, log, state, sourceFile);

  if (!result) {
    return { status: 'skipped' };
  }

  const { endorsements, lastCommitSha, lastUpdatedAt, lastFileSha, createdAt } = result;
  return {
    status: 'changed',
    credits: endorsements,
    sourceFile: {
      ...sourceFile,
      lastCommitSha,
      lastUpdatedAt,
      lastFileSha,
      createdAt: sourceFile.createdAt || createdAt || null,
    },
  };
}
