// @ts-check

import { describe, expect, it } from "vitest";

import { endorsementToUniqueKey } from "./endorsement-to-unique-key.js";

// The Turing Way moved from alan-turing-institute to the-turing-way.
// Its repo_id (155712190) stayed the same.
const OLD_OWNER = { id: 18304793, login: "alan-turing-institute" };
const NEW_OWNER = { id: 139483859, login: "the-turing-way" };
const REPO_ID = 155712190;

describe(endorsementToUniqueKey, () => {
  it("returns the same key for the same credit in a moved repo", () => {
    const credit = {
      repo_id: REPO_ID,
      creator_user_id: 1,
      recipient_user_id: 2,
      type: "doc",
    };

    expect(endorsementToUniqueKey({ ...credit, owner_id: OLD_OWNER.id })).toBe(
      endorsementToUniqueKey({ ...credit, owner_id: NEW_OWNER.id })
    );
  });

  it("returns a different key for a different type", () => {
    const credit = { repo_id: REPO_ID, creator_user_id: 1, recipient_user_id: 2 };

    expect(endorsementToUniqueKey({ ...credit, type: "code" })).not.toBe(
      endorsementToUniqueKey({ ...credit, type: "doc" })
    );
  });

  it("returns the same key when different people add the same contribution", () => {
    // Alice merges the PR that adds Bob as "code". Later, Carol merges a PR
    // that adds someone else; Bob is still in the file. Bob's "code"
    // contribution must not look new just because Carol merged the later PR.
    const credit = { repo_id: REPO_ID, recipient_user_id: 2, type: "code" };
    const ALICE = 1;
    const CAROL = 3;

    expect(endorsementToUniqueKey({ ...credit, creator_user_id: ALICE })).toBe(
      endorsementToUniqueKey({ ...credit, creator_user_id: CAROL })
    );
  });

  it("returns the same key for IDs read from CSV (strings) and from the API (numbers)", () => {
    expect(
      endorsementToUniqueKey({
        repo_id: REPO_ID,
        recipient_user_id: 2,
        type: "doc",
      })
    ).toBe(
      endorsementToUniqueKey({
        // @ts-expect-error CSV values are strings
        repo_id: String(REPO_ID),
        // @ts-expect-error CSV values are strings
        recipient_user_id: "2",
        type: "doc",
      })
    );
  });
});
