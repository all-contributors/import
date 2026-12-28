import { readFile } from 'node:fs/promises';

import {
  REMOVED_FILES_COLUMNS,
  REMOVED_FILES_PATH,
  SOURCE_FILES_COLUMNS,
  SOURCE_FILES_PATH,
} from './constants.ts';
import { type CsvRecord, readCsv } from './csv.ts';
import type { CsvPaths } from './find-config-files.ts';
import { sourceFilesToUniqueKey } from './source-file-to-unique-key.ts';
import { recordToSourceFile, sourceFileModel } from './source-file.ts';

/**
 * Check source-files.csv and removed-files.csv for mistakes.
 *
 * Checks that:
 * - each file has the right header and columns, and ends with a line break
 * - each config file is listed once, across both CSVs
 * - each row in source-files.csv fits `sourceFileModel`
 *
 * Rows in removed-files.csv aren't checked against the model, because some
 * repos were deleted before we saved their last_file_sha.
 *
 * @param paths - The CSVs to check.
 * @returns One message per problem. Empty when the data is fine.
 * @example
 * const problems = await checkData();
 * if (problems.length > 0) console.error(problems.join('\n'));
 */
export async function checkData(
  paths: CsvPaths = { removedFiles: REMOVED_FILES_PATH, sourceFiles: SOURCE_FILES_PATH },
): Promise<string[]> {
  const problems: string[] = [];
  const sourceFiles = await readRows(paths.sourceFiles, SOURCE_FILES_COLUMNS, problems);
  const removedFiles = await readRows(paths.removedFiles, REMOVED_FILES_COLUMNS, problems);

  /** The CSV each config file was first seen in. */
  const seenIn = new Map<string, string>();
  for (const [path, rows] of [
    [paths.sourceFiles, sourceFiles],
    [paths.removedFiles, removedFiles],
  ] as const) {
    for (const row of rows) {
      const key = sourceFilesToUniqueKey({ repoId: row.repo_id, path: row.path });
      const firstPath = seenIn.get(key);
      if (firstPath === undefined) seenIn.set(key, path);
      else if (firstPath === path) problems.push(`${describe(row)} is listed twice in ${path}`);
      else problems.push(`${describe(row)} is in both ${firstPath} and ${path}`);
    }
  }

  for (const row of sourceFiles) {
    const result = sourceFileModel.safeParse(recordToSourceFile(row));
    if (result.success) continue;
    const reasons = result.error.issues.map((issue) => `${issue.path.join('.')} ${issue.message}`);
    problems.push(`${describe(row)} in ${paths.sourceFiles}: ${reasons.join(', ')}`);
  }

  return problems;
}

/**
 * Read a CSV's rows, noting a problem instead of stopping if it's malformed.
 *
 * @param path - The CSV file.
 * @param columns - The columns the file should have, in order.
 * @param problems - The list to add problems to.
 * @returns The rows, or none if the file can't be read.
 */
async function readRows(
  path: string,
  columns: readonly string[],
  problems: string[],
): Promise<CsvRecord[]> {
  try {
    const rows = await readCsv(path, columns);
    // without it, the next new row would be glued onto the last one
    if (!(await readFile(path, 'utf8')).endsWith('\n')) {
      problems.push(`${path} doesn't end with a line break`);
    }
    return rows;
  } catch (error) {
    problems.push(error instanceof Error ? error.message : String(error));
    return [];
  }
}

/**
 * Name a row's config file, so it's easy to find in the CSV.
 *
 * @param row - The row, by column name.
 * @returns The repo, path and repo ID.
 */
function describe(row: CsvRecord): string {
  return `${row.owner_login}/${row.repo_name} ${row.path} (repo_id ${row.repo_id})`;
}
