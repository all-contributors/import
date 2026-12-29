// @ts-check

import { describe, expect, it } from "vitest";

import { endorsementToUniqueKey } from "./endorsement-to-unique-key.js";
import { keepNewEndorsements } from "./keep-new-endorsements.js";

const REPO_ID = 155712190;
const BOB = 2;
const DANA = 4;

describe(keepNewEndorsements, () => {
  it("returns one contribution when one contributor is added to a file with existing contributors", () => {
    // Bob is already in the data. A later PR adds Dana; the collector sees
    // both Bob and Dana in the file and returns both.
    const known = new Set([
      endorsementToUniqueKey({ repo_id: REPO_ID, recipient_user_id: BOB, type: "code" }),
    ]);
    const fromFile = [
      { repo_id: REPO_ID, recipient_user_id: BOB, type: "code" },
      { repo_id: REPO_ID, recipient_user_id: DANA, type: "doc" },
    ];

    expect(keepNewEndorsements(fromFile, known)).toEqual([
      { repo_id: REPO_ID, recipient_user_id: DANA, type: "doc" },
    ]);
  });

  it("keeps a contribution repeated within one run only once", () => {
    const known = new Set();
    const dana = { repo_id: REPO_ID, recipient_user_id: DANA, type: "doc" };

    expect(keepNewEndorsements([dana], known)).toHaveLength(1);
    expect(keepNewEndorsements([dana], known)).toHaveLength(0);
  });

  it("keeps a new contribution type for an existing contributor", () => {
    const known = new Set([
      endorsementToUniqueKey({ repo_id: REPO_ID, recipient_user_id: BOB, type: "code" }),
    ]);

    expect(
      keepNewEndorsements(
        [{ repo_id: REPO_ID, recipient_user_id: BOB, type: "doc" }],
        known
      )
    ).toHaveLength(1);
  });
});
