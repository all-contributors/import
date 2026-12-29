import assert from 'node:assert/strict';
import { test } from 'node:test';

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

test('a full row is valid', () => {
  assert.deepEqual(invalidFields({}), []);
});

test('a new file is valid before its commit and dates are known', () => {
  assert.deepEqual(
    invalidFields({ lastCommitSha: null, lastUpdatedAt: null, createdAt: null }),
    [],
  );
});

test('a 64-character Git hash is valid', () => {
  assert.deepEqual(invalidFields({ lastFileSha: 'a'.repeat(64) }), []);
});

test('the other fields must have a value', () => {
  for (const field of ['owner', 'ownerId', 'repo', 'repoId', 'path', 'lastFileSha']) {
    for (const value of ['', null, undefined]) {
      assert.deepEqual(invalidFields({ [field]: value }), [field]);
    }
  }
});

test('a value in the wrong format is invalid', () => {
  for (const changes of [
    { ownerId: 'jane' },
    { repoId: 'undefined' },
    { lastFileSha: 'abc' },
    { lastCommitSha: 'undefined' },
    { lastUpdatedAt: 'yesterday' },
    { createdAt: '2024-13-45T00:00:00Z' },
  ]) {
    assert.deepEqual(invalidFields(changes), Object.keys(changes));
  }
});

test('blank CSV values are read as null, and written back as blanks', () => {
  const row = ['1', 'jane', '100', 'site', '.all-contributorsrc', '', '', FILE.lastFileSha, ''];
  const record = Object.fromEntries(SOURCE_FILES_COLUMNS.map((column, i) => [column, row[i]]));
  const file = recordToSourceFile(record);

  assert.deepEqual(file, { ...FILE, lastCommitSha: null, lastUpdatedAt: null, createdAt: null });
  assert.deepEqual(sourceFileToRow(file), row);
});
