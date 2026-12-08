// @ts-check

import { test } from "node:test";
import assert from "node:assert/strict";

import { endorsementToUniqueKey } from "./endorsement-to-unique-key.js";
import { sourceFilesToUniqueKey } from "./source-file-to-unique-key.js";

// The Turing Way moved from alan-turing-institute to the-turing-way.
// Its repo_id (155712190) stayed the same.
const OLD_OWNER = { id: 18304793, login: "alan-turing-institute" };
const NEW_OWNER = { id: 139483859, login: "the-turing-way" };
const REPO_ID = 155712190;

test("credit key: same credit in a moved repo gets the same key", () => {
  const credit = {
    repo_id: REPO_ID,
    creator_user_id: 1,
    recipient_user_id: 2,
    type: "doc",
  };

  assert.equal(
    endorsementToUniqueKey({ ...credit, owner_id: OLD_OWNER.id }),
    endorsementToUniqueKey({ ...credit, owner_id: NEW_OWNER.id })
  );
});

test("credit key: a different type is a different credit", () => {
  const credit = { repo_id: REPO_ID, creator_user_id: 1, recipient_user_id: 2 };

  assert.notEqual(
    endorsementToUniqueKey({ ...credit, type: "code" }),
    endorsementToUniqueKey({ ...credit, type: "doc" })
  );
});

test("credit key: the same contribution added by different people gets the same key", () => {
  // Alice merges the PR that adds Bob as "code". Later, Carol merges a PR
  // that adds someone else; Bob is still in the file. Bob's "code"
  // contribution must not look new just because Carol merged the later PR.
  const credit = { repo_id: REPO_ID, recipient_user_id: 2, type: "code" };
  const ALICE = 1;
  const CAROL = 3;

  assert.equal(
    endorsementToUniqueKey({ ...credit, creator_user_id: ALICE }),
    endorsementToUniqueKey({ ...credit, creator_user_id: CAROL })
  );
});

test("credit key: IDs read from CSV (strings) match IDs from the API (numbers)", () => {
  assert.equal(
    endorsementToUniqueKey({
      repo_id: REPO_ID,
      recipient_user_id: 2,
      type: "doc",
    }),
    endorsementToUniqueKey({
      // @ts-expect-error CSV values are strings
      repo_id: String(REPO_ID),
      // @ts-expect-error CSV values are strings
      recipient_user_id: "2",
      type: "doc",
    })
  );
});

test("source-file key: a moved repo is still the same source file", () => {
  const file = { repoId: REPO_ID, repo: "the-turing-way", path: ".all-contributorsrc" };

  assert.equal(
    sourceFilesToUniqueKey({ ...file, owner: OLD_OWNER.login, ownerId: OLD_OWNER.id }),
    sourceFilesToUniqueKey({ ...file, owner: NEW_OWNER.login, ownerId: NEW_OWNER.id })
  );
});

test("source-file key: repos with the same name under different owners are different", () => {
  const file = { repo: "docs", path: ".all-contributorsrc" };

  assert.notEqual(
    sourceFilesToUniqueKey({ ...file, owner: "dapr-cn", ownerId: 1, repoId: 233526619 }),
    sourceFilesToUniqueKey({ ...file, owner: "eesast", ownerId: 2, repoId: 312625650 })
  );
});

test("source-file key: two files in the same repo are different", () => {
  const file = { owner: "o", ownerId: 1, repo: "r", repoId: REPO_ID };

  assert.notEqual(
    sourceFilesToUniqueKey({ ...file, path: ".all-contributorsrc" }),
    sourceFilesToUniqueKey({ ...file, path: "docs/.all-contributorsrc" })
  );
});
