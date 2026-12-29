import { appendFile } from 'node:fs/promises';

import type { Octokit } from 'octokit';
import type { Logger } from 'pino';

import {
  REMOVED_FILES_COLUMNS,
  REMOVED_FILES_PATH,
  SOURCE_FILES_COLUMNS,
  SOURCE_FILES_PATH,
} from './constants.ts';
import { formatCsvRow, readCsv } from './csv.ts';
import { createDuplicateFinder } from './find-duplicate-of.ts';
import { BATCH_SIZE as DATES_BATCH_SIZE, getFileDates } from './get-file-dates.ts';
import { removedFileKeys } from './removed-file-keys.ts';
import { searchSourceFiles } from './search-source-files.ts';
import { sourceFilesToUniqueKey } from './source-file-to-unique-key.ts';
import {
  recordToSourceFile,
  type SourceFile,
  sourceFileModel,
  sourceFileToRow,
} from './source-file.ts';

/** Where to read and write the CSVs. Tests use temporary files. */
export interface CsvPaths {
  removedFiles: string;
  sourceFiles: string;
}

/** What a run did with the search results. */
export interface FindSummary {
  /** Copies of known files, added to removed-files.csv. */
  copies: number;
  /** New files, added to source-files.csv. */
  newFiles: number;
  /** Search results with a missing or invalid value. Not saved. */
  skippedInvalid: number;
  skippedKnown: number;
  skippedRemoved: number;
}

/**
 * Search GitHub for `.all-contributorsrc` files and save the new ones.
 *
 * New files go to source-files.csv with their SHA and dates. A new file that
 * copies a known one goes to removed-files.csv instead. A search result that
 * doesn't fit `sourceFileModel` is logged and skipped. Rows are only added at
 * the end; existing rows never change.
 *
 * @param octokit - An authenticated client.
 * @param logger - Where to log progress.
 * @param paths - The CSVs to read and add to.
 * @returns How many files were added and skipped.
 * @throws When a CSV is missing, empty or malformed. Nothing is written then.
 */
export async function findConfigFiles(
  octokit: Octokit,
  logger: Logger,
  paths: CsvPaths = { removedFiles: REMOVED_FILES_PATH, sourceFiles: SOURCE_FILES_PATH },
): Promise<FindSummary> {
  const knownFiles = (await readCsv(paths.sourceFiles, SOURCE_FILES_COLUMNS)).map(
    recordToSourceFile,
  );
  const knownKeys = new Set(knownFiles.map(sourceFilesToUniqueKey));
  // deleted files and copies stay out of source-files.csv
  const removedKeys = removedFileKeys(await readCsv(paths.removedFiles, REMOVED_FILES_COLUMNS));
  const duplicates = createDuplicateFinder(octokit, logger, knownFiles);

  const summary: FindSummary = {
    copies: 0,
    newFiles: 0,
    skippedInvalid: 0,
    skippedKnown: 0,
    skippedRemoved: 0,
  };
  /** New files waiting for their dates, which are looked up in batches. */
  let waiting: SourceFile[] = [];
  let numSearchResults = 0;

  for await (const result of searchSourceFiles(octokit, logger)) {
    numSearchResults += 1;
    if (numSearchResults % 100 === 0) {
      logger.info({ numSearchResults }, 'Handling search results');
    }

    const file: SourceFile = {
      owner: result.repository.owner.login,
      ownerId: String(result.repository.owner.id),
      repo: result.repository.name,
      repoId: String(result.repository.id),
      path: result.path,
      lastFileSha: result.sha,
      lastCommitSha: null,
      lastUpdatedAt: null,
      createdAt: null,
    };
    const fileLogger = logger.child({ owner: file.owner, repo: file.repo, path: file.path });

    // skip a bad search result, so the good ones are still saved. The workflow
    // fails after it pushes them.
    const { error } = sourceFileModel.safeParse(file);
    if (error) {
      summary.skippedInvalid += 1;
      const reasons = error.issues.map((issue) => `${issue.path.join('.')} ${issue.message}`);
      fileLogger.warn(`Skipped an invalid search result: ${reasons.join(', ')}`);
      continue;
    }

    const key = sourceFilesToUniqueKey(file);

    // counted, not logged one by one: most search results are known files
    if (knownKeys.has(key)) {
      summary.skippedKnown += 1;
      continue;
    }
    if (removedKeys.has(key)) {
      summary.skippedRemoved += 1;
      continue;
    }

    // a copy goes straight to removed-files.csv, so it never gets credits
    const duplicateOf = await duplicates.findDuplicateOf(file, result.sha);
    if (duplicateOf) {
      const removedAt = new Date().toISOString();
      await appendFile(
        paths.removedFiles,
        formatCsvRow([...sourceFileToRow(file), removedAt, 'duplicate', duplicateOf]),
      );
      removedKeys.add(key);
      summary.copies += 1;
      fileLogger.info(`Copy of ${duplicateOf}, added to ${paths.removedFiles}`);
      continue;
    }

    // later copies of this file in the same run point to it
    duplicates.add(file, result.sha);
    knownKeys.add(key);
    waiting.push(file);
    summary.newFiles += 1;
    fileLogger.info('New source file found');
    if (waiting.length >= DATES_BATCH_SIZE) {
      await addNewFiles(octokit, waiting, paths.sourceFiles);
      waiting = [];
    }
  }

  // add the last new files that didn't fill a whole batch
  await addNewFiles(octokit, waiting, paths.sourceFiles);

  logger.info(
    summary,
    `Added ${String(summary.newFiles)} new files and ${String(summary.copies)} copies. ` +
      `Skipped ${String(summary.skippedKnown)} known files, ${String(summary.skippedRemoved)} removed files ` +
      `and ${String(summary.skippedInvalid)} invalid search results.`,
  );
  return summary;
}

/**
 * Look up the dates of new files and add them to source-files.csv.
 *
 * Leaves last_commit_sha empty: that tells the Update credits workflow the
 * file's history was never loaded.
 *
 * @param octokit - An authenticated client.
 * @param files - New files, each with lastFileSha set.
 * @param path - The source-files.csv to add to.
 */
async function addNewFiles(octokit: Octokit, files: SourceFile[], path: string): Promise<void> {
  if (files.length === 0) return;
  const dates = await getFileDates(octokit, files);
  const rows = files.map((file) => formatCsvRow(sourceFileToRow({ ...file, ...dates.get(file) })));
  await appendFile(path, rows.join(''));
}
