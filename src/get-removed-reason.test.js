// @ts-check

import { describe, expect, it } from "vitest";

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

describe(getRemovedReason, () => {
  it("returns deleted for a missing repo", async () => {
    expect(await getRemovedReason(fakeOctokit(404), file)).toBe("deleted");
  });

  it("returns file-removed when the repo still exists", async () => {
    expect(await getRemovedReason(fakeOctokit(200), file)).toBe("file-removed");
  });

  it("returns blocked for a repo GitHub blocked", async () => {
    const octokit = fakeOctokit(403, { block: { reason: "private_information" } });
    expect(await getRemovedReason(octokit, file)).toBe("blocked");
  });

  it("throws other errors, including a 403 that isn't a block", async () => {
    await expect(getRemovedReason(fakeOctokit(500), file)).rejects.toMatchObject({
      status: 500,
    });
    await expect(getRemovedReason(fakeOctokit(403), file)).rejects.toMatchObject({
      status: 403,
    });
  });
});
