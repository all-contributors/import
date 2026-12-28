import type { CsvRecord } from './csv.ts';

/** A `.all-contributorsrc` file in a public repo: one row of source-files.csv. */
export interface SourceFile {
  owner: string;
  /** A number from the API, or a string from a CSV. */
  ownerId: number | string;
  repo: string;
  /** A number from the API, or a string from a CSV. */
  repoId: number | string;
  path: string;
  /** Empty until the Update credits workflow loads the file's history. */
  lastCommitSha?: string;
  lastUpdatedAt?: string;
  /** The file's Git blob hash. */
  lastFileSha?: string;
  /** When the file was first committed, from its oldest commit. */
  createdAt?: string;
}

/**
 * Turn a source-files.csv row into a source file.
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
    lastCommitSha: record.last_commit_sha,
    lastUpdatedAt: record.last_updated_at,
    lastFileSha: record.last_file_sha,
    createdAt: record.created_at,
  };
}

/**
 * Make a file's source-files.csv values, in SOURCE_FILES_COLUMNS order.
 *
 * @param file - The file. Fields that aren't set become empty values.
 * @returns The 9 values.
 */
export function sourceFileToRow(file: SourceFile): string[] {
  return [
    String(file.ownerId),
    file.owner,
    String(file.repoId),
    file.repo,
    file.path,
    file.lastCommitSha ?? '',
    file.lastUpdatedAt ?? '',
    file.lastFileSha ?? '',
    file.createdAt ?? '',
  ];
}
