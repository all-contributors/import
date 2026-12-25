// @ts-check

import { test } from "node:test";
import assert from "node:assert/strict";

import { REMOVED_FILES_COLUMNS } from "./constants.js";
import { removedFileKeys } from "./removed-file-keys.js";
import { sourceFilesToUniqueKey } from "./source-file-to-unique-key.js";

const header = REMOVED_FILES_COLUMNS.join(",");

/**
 * Make a removed-files.csv row for a file.
 *
 * @param {string} repoId - The repo's GitHub id.
 * @param {string} path - The file's path.
 * @param {string} reason - The removed_reason.
 * @returns {string} One CSV line.
 */
function removedRow(repoId, path, reason) {
  return `1,jane,${repoId},site,${path},abc,2024-01-01T00:00:00Z,def,2020-01-01T00:00:00Z,2026-12-25T00:00:00Z,${reason},`;
}

/**
 * Make the key a search result gets, with a numeric repo id like the API returns.
 *
 * @param {number} repoId - The repo's GitHub id.
 * @param {string} path - The file's path.
 * @returns {string} The search result's key.
 */
function searchResultKey(repoId, path) {
  // @ts-expect-error - only repoId and path are needed for the key
  return sourceFilesToUniqueKey({ repoId, path });
}

test("a search result listed in removed-files.csv is skipped", () => {
  const keys = removedFileKeys(
    [header, removedRow("42", ".all-contributorsrc", "deleted")].join("\n") + "\n"
  );
  assert.equal(keys.has(searchResultKey(42, ".all-contributorsrc")), true);
});

test("a new file is still added", () => {
  const keys = removedFileKeys(
    [header, removedRow("42", ".all-contributorsrc", "duplicate")].join("\n") + "\n"
  );
  assert.equal(keys.has(searchResultKey(43, ".all-contributorsrc")), false);
  assert.equal(keys.has(searchResultKey(42, "docs/.all-contributorsrc")), false);
});

test("a file with only the header has no keys", () => {
  assert.equal(removedFileKeys(header + "\n").size, 0);
});
