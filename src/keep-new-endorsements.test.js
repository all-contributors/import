// @ts-check

import { test } from "node:test";
import assert from "node:assert/strict";

import { endorsementToUniqueKey } from "./endorsement-to-unique-key.js";
import { keepNewEndorsements } from "./keep-new-endorsements.js";

const REPO_ID = 155712190;
const BOB = 2;
const DANA = 4;

test("adding one contributor to a file with existing contributors yields one contribution", () => {
  // Bob is already in the data. A later PR adds Dana; the collector sees
  // both Bob and Dana in the file and returns both.
  const known = new Set([
    endorsementToUniqueKey({ repo_id: REPO_ID, recipient_user_id: BOB, type: "code" }),
  ]);
  const fromFile = [
    { repo_id: REPO_ID, recipient_user_id: BOB, type: "code" },
    { repo_id: REPO_ID, recipient_user_id: DANA, type: "doc" },
  ];

  assert.deepEqual(keepNewEndorsements(fromFile, known), [
    { repo_id: REPO_ID, recipient_user_id: DANA, type: "doc" },
  ]);
});

test("a contribution repeated within one run is kept only once", () => {
  const known = new Set();
  const dana = { repo_id: REPO_ID, recipient_user_id: DANA, type: "doc" };

  assert.equal(keepNewEndorsements([dana], known).length, 1);
  assert.equal(keepNewEndorsements([dana], known).length, 0);
});

test("a new contribution type for an existing contributor is kept", () => {
  const known = new Set([
    endorsementToUniqueKey({ repo_id: REPO_ID, recipient_user_id: BOB, type: "code" }),
  ]);

  assert.equal(
    keepNewEndorsements([{ repo_id: REPO_ID, recipient_user_id: BOB, type: "doc" }], known)
      .length,
    1
  );
});
