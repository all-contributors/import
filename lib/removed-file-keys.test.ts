import assert from 'node:assert/strict';
import { test } from 'node:test';

import type { CsvRecord } from './csv.ts';
import { removedFileKeys } from './removed-file-keys.ts';
import { sourceFilesToUniqueKey } from './source-file-to-unique-key.ts';

/**
 * Make a removed-files.csv row, with only the columns the key uses.
 *
 * @param repoId - The repo's GitHub id, a string like every CSV value.
 * @param path - The file's path.
 * @returns The row.
 */
function removedRow(repoId: string, path: string): CsvRecord {
  return { path, repo_id: repoId };
}

test('a search result listed in removed-files.csv is skipped', () => {
  const keys = removedFileKeys([removedRow('42', '.all-contributorsrc')]);
  // search results have a numeric repo id, like the API returns
  assert.equal(keys.has(sourceFilesToUniqueKey({ repoId: 42, path: '.all-contributorsrc' })), true);
});

test('a new file is still added', () => {
  const keys = removedFileKeys([removedRow('42', '.all-contributorsrc')]);
  assert.equal(
    keys.has(sourceFilesToUniqueKey({ repoId: 43, path: '.all-contributorsrc' })),
    false,
  );
  assert.equal(
    keys.has(sourceFilesToUniqueKey({ repoId: 42, path: 'docs/.all-contributorsrc' })),
    false,
  );
});
