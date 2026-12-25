// @ts-check

import { REMOVED_FILES_COLUMNS } from "./constants.js";
import { sourceFilesToUniqueKey } from "./source-file-to-unique-key.js";

/**
 * Build the set of keys for files listed in removed-files.csv.
 *
 * Uses the same key as known source files (`repo_id` and path), so a search
 * result can be checked against it with `sourceFilesToUniqueKey`. The search
 * skips these files, so deleted files and copies aren't added back to
 * source-files.csv.
 *
 * @param {string} removedFilesData - The contents of removed-files.csv, header included.
 * @returns {Set<string>} One key per removed file.
 * @example
 * const removedKeys = removedFileKeys(await readFile(REMOVED_FILES_PATH, "utf8"));
 * removedKeys.has(sourceFilesToUniqueKey({ repoId: 123, path: ".all-contributorsrc" }));
 */
export function removedFileKeys(removedFilesData) {
  const repoIdIndex = REMOVED_FILES_COLUMNS.indexOf("repo_id");
  const pathIndex = REMOVED_FILES_COLUMNS.indexOf("path");
  const keys = new Set();
  for (const line of removedFilesData.trim().split("\n").slice(1)) {
    if (!line) continue;
    const row = line.split(",");
    // @ts-expect-error - only repoId and path are needed for the key
    keys.add(sourceFilesToUniqueKey({ repoId: row[repoIdIndex], path: row[pathIndex] }));
  }
  return keys;
}
