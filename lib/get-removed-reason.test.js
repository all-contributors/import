// @ts-check

import { test } from "node:test";
import assert from "node:assert/strict";

import { getRemovedReason } from "./get-removed-reason.js";

/**
 * Make a fake client whose repo request returns the given status.
 *
 * @param {number} status - 200 for a repo that exists, or an error status.
 * @param {object} [data] - The error response body, such as `{ block: {...} }`.
 * @returns {any} The fake client.
 */
function fakeOctokit(status, data = {}) {
  return {
    request: async () => {
      if (status === 200) return { data: {} };
      throw Object.assign(new Error(`HTTP ${status}`), { status, response: { data } });
    },
  };
}

const file = { owner: "jane", repo: "site" };

test("a missing repo is deleted", async () => {
  assert.equal(await getRemovedReason(fakeOctokit(404), file), "deleted");
});

test("a repo that exists means only the file was removed", async () => {
  assert.equal(await getRemovedReason(fakeOctokit(200), file), "file-removed");
});

test("a repo GitHub blocked is blocked", async () => {
  const octokit = fakeOctokit(403, { block: { reason: "private_information" } });
  assert.equal(await getRemovedReason(octokit, file), "blocked");
});

test("other errors are thrown, including a 403 that isn't a block", async () => {
  await assert.rejects(getRemovedReason(fakeOctokit(500), file), { status: 500 });
  await assert.rejects(getRemovedReason(fakeOctokit(403), file), { status: 403 });
});
