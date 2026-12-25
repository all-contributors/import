// @ts-check

import { test } from "node:test";
import assert from "node:assert/strict";

import { duplicateOfValue, findDuplicateOf, indexBySha } from "./find-duplicate-of.js";

const realConfig = JSON.stringify({ projectName: "site", contributors: [{ login: "jane" }] });
const blankTemplate = JSON.stringify({ projectName: "", contributors: [] });

/**
 * Make a fake octokit whose blob request returns the given text, and count its requests.
 *
 * @param {string | Error} result - The blob's text, or an error to throw.
 * @returns {{ request: (route: string, params: object) => Promise<any>, calls: number }} The fake client.
 */
function fakeOctokit(result) {
  const octokit = {
    calls: 0,
    async request() {
      octokit.calls += 1;
      if (result instanceof Error) throw result;
      return { data: { content: Buffer.from(result).toString("base64"), encoding: "base64" } };
    },
  };
  return octokit;
}

const known = indexBySha([
  { repoId: 1, path: ".all-contributorsrc", lastFileSha: "aaa" },
  { repoId: 2, path: "docs/.all-contributorsrc", lastFileSha: "aaa" },
  { repoId: 3, path: ".all-contributorsrc", lastFileSha: "" },
]);
const newFile = { owner: "copier", repo: "clone" };

test("duplicate_of is repo_id/path", () => {
  assert.equal(duplicateOfValue({ repoId: 123, path: "a/.all-contributorsrc" }), "123/a/.all-contributorsrc");
});

test("indexBySha keeps the first file for each SHA and skips empty SHAs", () => {
  assert.deepEqual([...known], [["aaa", "1/.all-contributorsrc"]]);
});

test("a new file with a known SHA and a real config is a copy", async () => {
  const octokit = fakeOctokit(realConfig);
  assert.equal(await findDuplicateOf(octokit, newFile, "aaa", known), "1/.all-contributorsrc");
});

test("a new file with a new SHA isn't a copy, and its content isn't fetched", async () => {
  const octokit = fakeOctokit(realConfig);
  assert.equal(await findDuplicateOf(octokit, newFile, "bbb", known), null);
  assert.equal(octokit.calls, 0);
});

test("a blank template with a known SHA isn't a copy", async () => {
  assert.equal(await findDuplicateOf(fakeOctokit(blankTemplate), newFile, "aaa", known), null);
});

test("invalid JSON with a known SHA isn't a copy", async () => {
  assert.equal(await findDuplicateOf(fakeOctokit('{"projectName": "site",}'), newFile, "aaa", known), null);
});

test("a file whose content can't be fetched isn't a copy", async () => {
  assert.equal(await findDuplicateOf(fakeOctokit(new Error("Not Found")), newFile, "aaa", known), null);
});
