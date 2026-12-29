import { describe, expect, it } from 'vitest';

import { sourceFilesToUniqueKey } from './source-file-to-unique-key.ts';

// The Turing Way moved from alan-turing-institute to the-turing-way.
// Its repo_id (155712190) stayed the same.
const OLD_OWNER = { id: '18304793', login: 'alan-turing-institute' };
const NEW_OWNER = { id: '139483859', login: 'the-turing-way' };
const REPO_ID = '155712190';

describe(sourceFilesToUniqueKey, () => {
  it('returns the same key for a moved repo', () => {
    const file = { path: '.all-contributorsrc', repo: 'the-turing-way', repoId: REPO_ID };
    const before = { ...file, owner: OLD_OWNER.login, ownerId: OLD_OWNER.id };
    const after = { ...file, owner: NEW_OWNER.login, ownerId: NEW_OWNER.id };

    expect(sourceFilesToUniqueKey(before)).toBe(sourceFilesToUniqueKey(after));
  });

  it('returns different keys for repos with the same name under different owners', () => {
    const file = { path: '.all-contributorsrc', repo: 'docs' };
    const dapr = { ...file, owner: 'dapr-cn', ownerId: '1', repoId: '233526619' };
    const eesast = { ...file, owner: 'eesast', ownerId: '2', repoId: '312625650' };

    expect(sourceFilesToUniqueKey(dapr)).not.toBe(sourceFilesToUniqueKey(eesast));
  });

  it('returns different keys for two files in the same repo', () => {
    expect(sourceFilesToUniqueKey({ path: '.all-contributorsrc', repoId: REPO_ID })).not.toBe(
      sourceFilesToUniqueKey({ path: 'docs/.all-contributorsrc', repoId: REPO_ID }),
    );
  });
});
