// @ts-check

import { test } from "node:test";
import assert from "node:assert/strict";

import { createDuplicateFinder, duplicateOfValue } from "./find-duplicate-of.js";

const realConfig = JSON.stringify({ projectName: "site", contributors: [{ login: "jane" }] });
const blankTemplate = JSON.stringify({ projectName: "", contributors: [] });

/**
 * Make a fake octokit whose blob request returns the given text, and record its requests.
 *
 * @param {string | Error} result - The blob's text, or an error to throw.
 * @param {string} [encoding] - The encoding the API reports, "base64" by default.
 * @returns {{ request: (route: string, params: any) => Promise<any>, calls: any[] }} The fake client.
 */
function fakeOctokit(result, encoding = "base64") {
  const octokit = {
    /** @type {any[]} */
    calls: [],
    /**
     * Record the request and return the blob, or throw.
     *
     * @param {string} route - The REST route.
     * @param {any} params - The route's parameters.
     * @returns {Promise<any>} A fake blob response.
     */
    async request(route, params) {
      octokit.calls.push({ route, params });
      if (result instanceof Error) throw result;
      const content = encoding === "base64" ? Buffer.from(result).toString("base64") : result;
      return { data: { content, encoding } };
    },
  };
  return octokit;
}

/**
 * Make a logger that records warnings.
 *
 * @returns {{ warn: (obj: object, msg: string) => void, warnings: string[] }} The fake logger.
 */
function fakeLogger() {
  /** @type {string[]} */
  const warnings = [];
  return { warnings, warn: (_obj, msg) => warnings.push(msg) };
}

const known = [
  { repoId: 1, owner: "jane", repo: "site", path: ".all-contributorsrc", lastFileSha: "aaa" },
  { repoId: 2, owner: "joe", repo: "docs", path: "docs/.all-contributorsrc", lastFileSha: "aaa" },
  { repoId: 3, owner: "kim", repo: "app", path: ".all-contributorsrc", lastFileSha: "" },
];
const newFile = { repoId: 9, owner: "copier", repo: "clone", path: ".all-contributorsrc" };

test("duplicate_of is repo_id/path", () => {
  assert.equal(duplicateOfValue({ repoId: 123, path: "a/.all-contributorsrc" }), "123/a/.all-contributorsrc");
});

test("a new file in another repo with a known SHA and a real config is a copy of the first known file", async () => {
  const octokit = fakeOctokit(realConfig);
  const finder = createDuplicateFinder(octokit, fakeLogger(), known);
  assert.equal(await finder.findDuplicateOf(newFile, "aaa"), "1/.all-contributorsrc");
  assert.deepEqual(octokit.calls, [
    {
      route: "GET /repos/{owner}/{repo}/git/blobs/{file_sha}",
      params: { owner: "copier", repo: "clone", file_sha: "aaa" },
    },
  ]);
});

test("a new file with a new SHA, or no SHA, isn't a copy, and nothing is fetched", async () => {
  const octokit = fakeOctokit(realConfig);
  const finder = createDuplicateFinder(octokit, fakeLogger(), known);
  assert.equal(await finder.findDuplicateOf(newFile, "bbb"), null);
  assert.equal(await finder.findDuplicateOf(newFile, undefined), null);
  assert.equal(octokit.calls.length, 0);
});

test("a file moved within the same repo isn't a copy", async () => {
  const octokit = fakeOctokit(realConfig);
  const finder = createDuplicateFinder(octokit, fakeLogger(), known);
  const moved = { repoId: 2, owner: "joe", repo: "docs", path: ".all-contributorsrc" };
  assert.equal(await finder.findDuplicateOf(moved, "aaa"), null);
  assert.equal(octokit.calls.length, 0);
});

test("a repo deleted and recreated under the same name isn't a copy of its old self", async () => {
  const finder = createDuplicateFinder(fakeOctokit(realConfig), fakeLogger(), known);
  const recreated = { repoId: 42, owner: "Jane", repo: "Site", path: ".all-contributorsrc" };
  assert.equal(await finder.findDuplicateOf(recreated, "aaa"), null);
});

test("a blank template or invalid JSON with a known SHA isn't a copy", async () => {
  const blank = createDuplicateFinder(fakeOctokit(blankTemplate), fakeLogger(), known);
  assert.equal(await blank.findDuplicateOf(newFile, "aaa"), null);
  const broken = createDuplicateFinder(fakeOctokit('{"projectName": "site",}'), fakeLogger(), known);
  assert.equal(await broken.findDuplicateOf(newFile, "aaa"), null);
});

test("content that isn't base64-encoded is read as text", async () => {
  const finder = createDuplicateFinder(fakeOctokit(realConfig, "utf-8"), fakeLogger(), known);
  assert.equal(await finder.findDuplicateOf(newFile, "aaa"), "1/.all-contributorsrc");
});

test("each SHA's content is fetched once per run", async () => {
  const octokit = fakeOctokit(realConfig);
  const finder = createDuplicateFinder(octokit, fakeLogger(), known);
  await finder.findDuplicateOf(newFile, "aaa");
  await finder.findDuplicateOf({ ...newFile, repoId: 10, repo: "clone2" }, "aaa");
  assert.equal(octokit.calls.length, 1);
});

test("a file whose content can't be fetched isn't a copy, and a warning is logged", async () => {
  const logger = fakeLogger();
  const finder = createDuplicateFinder(fakeOctokit(new Error("Not Found")), logger, known);
  assert.equal(await finder.findDuplicateOf(newFile, "aaa"), null);
  assert.equal(logger.warnings.length, 1);
});

test("a file added during the run is the original for later copies", async () => {
  const finder = createDuplicateFinder(fakeOctokit(realConfig), fakeLogger(), known);
  const first = { repoId: 20, owner: "amy", repo: "new", path: ".all-contributorsrc" };
  assert.equal(await finder.findDuplicateOf(first, "ccc"), null);
  finder.add(first, "ccc");
  assert.equal(await finder.findDuplicateOf(newFile, "ccc"), "20/.all-contributorsrc");
});
