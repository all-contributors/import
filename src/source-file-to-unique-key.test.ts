import assert from 'node:assert/strict';
import { test } from 'node:test';

import { sourceFilesToUniqueKey } from './source-file-to-unique-key.ts';

// The Turing Way moved from alan-turing-institute to the-turing-way.
// Its repo_id (155712190) stayed the same.
const OLD_OWNER = { id: '18304793', login: 'alan-turing-institute' };
const NEW_OWNER = { id: '139483859', login: 'the-turing-way' };
const REPO_ID = '155712190';

test('a moved repo is still the same source file', () => {
  const file = { path: '.all-contributorsrc', repo: 'the-turing-way', repoId: REPO_ID };
  const before = { ...file, owner: OLD_OWNER.login, ownerId: OLD_OWNER.id };
  const after = { ...file, owner: NEW_OWNER.login, ownerId: NEW_OWNER.id };

  assert.equal(sourceFilesToUniqueKey(before), sourceFilesToUniqueKey(after));
});

test('repos with the same name under different owners are different', () => {
  const file = { path: '.all-contributorsrc', repo: 'docs' };
  const dapr = { ...file, owner: 'dapr-cn', ownerId: '1', repoId: '233526619' };
  const eesast = { ...file, owner: 'eesast', ownerId: '2', repoId: '312625650' };

  assert.notEqual(sourceFilesToUniqueKey(dapr), sourceFilesToUniqueKey(eesast));
});

test('two files in the same repo are different', () => {
  assert.notEqual(
    sourceFilesToUniqueKey({ path: '.all-contributorsrc', repoId: REPO_ID }),
    sourceFilesToUniqueKey({ path: 'docs/.all-contributorsrc', repoId: REPO_ID }),
  );
});
