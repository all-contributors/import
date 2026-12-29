import { describe, expect, it } from 'vitest';

import { SOURCE_FILES_COLUMNS } from './constants.ts';
import {
  recordToSourceFile,
  type SourceFile,
  sourceFileModel,
  sourceFileToRow,
} from './source-file.ts';

const FILE: SourceFile = {
  owner: 'jane',
  ownerId: '1',
  repo: 'site',
  repoId: '100',
  path: '.all-contributorsrc',
  lastFileSha: 'a'.repeat(40),
  lastCommitSha: 'b'.repeat(40),
  lastUpdatedAt: '2024-01-01T00:00:00Z',
  createdAt: '2020-01-01T00:00:00Z',
};

/**
 * Check a file against the model.
 *
 * @param changes - Values to change in a valid file.
 * @returns The names of the invalid fields.
 */
function invalidFields(changes: Record<string, unknown>): string[] {
  const result = sourceFileModel.safeParse({ ...FILE, ...changes });
  return result.success ? [] : result.error.issues.map((issue) => issue.path.join('.'));
}

describe('sourceFileModel', () => {
  it('accepts a full row', () => {
    expect(invalidFields({})).toEqual([]);
  });

  it('accepts a new file before its commit and dates are known', () => {
    expect(invalidFields({ lastCommitSha: null, lastUpdatedAt: null, createdAt: null })).toEqual(
      [],
    );
  });

  it('accepts a 64-character Git hash', () => {
    expect(invalidFields({ lastFileSha: 'a'.repeat(64) })).toEqual([]);
  });

  it('rejects a missing value in the other fields', () => {
    for (const field of ['owner', 'ownerId', 'repo', 'repoId', 'path', 'lastFileSha']) {
      for (const value of ['', null, undefined]) {
        expect(invalidFields({ [field]: value })).toEqual([field]);
      }
    }
  });

  it('rejects a value in the wrong format', () => {
    for (const changes of [
      { ownerId: 'jane' },
      { repoId: 'undefined' },
      { lastFileSha: 'abc' },
      { lastCommitSha: 'undefined' },
      { lastUpdatedAt: 'yesterday' },
      { createdAt: '2024-13-45T00:00:00Z' },
    ]) {
      expect(invalidFields(changes)).toEqual(Object.keys(changes));
    }
  });
});

/** A CSV row for a new file, whose commit and dates are blank. */
const NEW_ROW = ['1', 'jane', '100', 'site', '.all-contributorsrc', '', '', FILE.lastFileSha, ''];
const NEW_FILE: SourceFile = { ...FILE, lastCommitSha: null, lastUpdatedAt: null, createdAt: null };

describe(recordToSourceFile, () => {
  it('reads blank CSV values as null', () => {
    const record = Object.fromEntries(
      SOURCE_FILES_COLUMNS.map((column, i) => [column, NEW_ROW[i]]),
    );
    expect(recordToSourceFile(record)).toEqual(NEW_FILE);
  });
});

describe(sourceFileToRow, () => {
  it('writes null values as blanks', () => {
    expect(sourceFileToRow(NEW_FILE)).toEqual(NEW_ROW);
  });
});
