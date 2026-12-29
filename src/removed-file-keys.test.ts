import { describe, expect, it } from 'vitest';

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

describe(removedFileKeys, () => {
  it('includes a search result listed in removed-files.csv', () => {
    const keys = removedFileKeys([removedRow('42', '.all-contributorsrc')]);
    expect(keys.has(sourceFilesToUniqueKey({ repoId: '42', path: '.all-contributorsrc' }))).toBe(
      true,
    );
  });

  it("doesn't include a new file", () => {
    const keys = removedFileKeys([removedRow('42', '.all-contributorsrc')]);
    expect(keys.has(sourceFilesToUniqueKey({ repoId: '43', path: '.all-contributorsrc' }))).toBe(
      false,
    );
    expect(
      keys.has(sourceFilesToUniqueKey({ repoId: '42', path: 'docs/.all-contributorsrc' })),
    ).toBe(false);
  });
});
