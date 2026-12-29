import { z } from 'zod';

import type { CsvRecord } from './csv.ts';

/** A `.all-contributorsrc` file in a public repo: one row of source-files.csv. */
export interface SourceFile {
  owner: string;
  ownerId: string;
  repo: string;
  repoId: string;
  path: string;
  /** The file's Git blob hash. */
  lastFileSha: string;
  /** Null until the Update credits workflow loads the file's history. */
  lastCommitSha: string | null;
  /** Null if we couldn't look up the file's dates. */
  lastUpdatedAt: string | null;
  /** When the file was first committed. Null if we couldn't look it up. */
  createdAt: string | null;
}

/** A GitHub ID: digits only. */
const githubId = z.string().regex(/^\d+$/, 'must be a number');

/** A Git hash: 40 characters, or 64 in repos that use SHA-256. */
const gitHash = z.string().regex(/^([0-9a-f]{40}|[0-9a-f]{64})$/, 'must be a Git hash');

const notBlank = z.string().min(1, "can't be blank");

/** A date and time in UTC, such as 2026-12-27T12:11:00Z. */
const dateTime = z.iso.datetime('must be a date and time, such as 2026-12-27T12:11:00Z');

/**
 * What a valid row of source-files.csv looks like.
 *
 * Checks the real values while the code runs, which the `SourceFile` type
 * can't do. A nullable field can be blank, but a value in it must be valid.
 *
 * @example
 * const result = sourceFileModel.safeParse(file);
 * if (!result.success) console.warn(result.error.issues);
 */
export const sourceFileModel: z.ZodType<SourceFile> = z.object({
  owner: notBlank,
  ownerId: githubId,
  repo: notBlank,
  repoId: githubId,
  path: notBlank,
  lastFileSha: gitHash,
  lastCommitSha: gitHash.nullable(),
  lastUpdatedAt: dateTime.nullable(),
  createdAt: dateTime.nullable(),
});

/**
 * Turn a source-files.csv row into a source file.
 *
 * Doesn't check the values. Use `sourceFileModel` for that.
 *
 * @param record - The row, by column name.
 * @returns The source file.
 */
export function recordToSourceFile(record: CsvRecord): SourceFile {
  return {
    owner: record.owner_login,
    ownerId: record.owner_id,
    repo: record.repo_name,
    repoId: record.repo_id,
    path: record.path,
    lastCommitSha: record.last_commit_sha || null,
    lastUpdatedAt: record.last_updated_at || null,
    lastFileSha: record.last_file_sha,
    createdAt: record.created_at || null,
  };
}

/**
 * Make a file's source-files.csv values, in SOURCE_FILES_COLUMNS order.
 *
 * @param file - The file. Null fields become blank values.
 * @returns The 9 values.
 */
export function sourceFileToRow(file: SourceFile): string[] {
  return [
    file.ownerId,
    file.owner,
    file.repoId,
    file.repo,
    file.path,
    file.lastCommitSha ?? '',
    file.lastUpdatedAt ?? '',
    file.lastFileSha,
    file.createdAt ?? '',
  ];
}
