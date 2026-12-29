import type { CsvRecord } from './csv.ts';
import { sourceFilesToUniqueKey } from './source-file-to-unique-key.ts';

/**
 * Build the set of keys for files listed in removed-files.csv.
 *
 * Uses the same key as known source files (`repo_id` and path), so a search
 * result can be checked against it with `sourceFilesToUniqueKey`. The search
 * skips these files, so deleted files and copies aren't added back to
 * source-files.csv.
 *
 * @param records - The rows of removed-files.csv.
 * @returns One key per removed file.
 * @example
 * const removedKeys = removedFileKeys(await readCsv(REMOVED_FILES_PATH, REMOVED_FILES_COLUMNS));
 * removedKeys.has(sourceFilesToUniqueKey({ repoId: "123", path: ".all-contributorsrc" }));
 */
export function removedFileKeys(records: readonly CsvRecord[]): Set<string> {
  return new Set(
    records.map((record) => sourceFilesToUniqueKey({ repoId: record.repo_id, path: record.path })),
  );
}
