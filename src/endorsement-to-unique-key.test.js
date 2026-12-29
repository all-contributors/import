// @ts-check

import { test } from "node:test";
import assert from "node:assert/strict";

import { endorsementToUniqueKey } from "./endorsement-to-unique-key.js";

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
