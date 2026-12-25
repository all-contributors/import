// @ts-check

import { test } from "node:test";
import assert from "node:assert/strict";

import { getFileDates, BATCH_SIZE } from "./get-file-dates.js";

/**
 * Make a fake client whose files have the given commit dates.
 *
 * Each file's history is newest first, like GitHub's. The client reads
 * `after` cursors ("<sha> <index>") the way GitHub does.
 *
 * @param {Record<string, string[]>} histories - Commit dates by "owner/repo/path".
 * @param {{ failRepo?: string }} [options] - A repo name to treat as missing.
 * @returns {{ octokit: any, calls: number[] }} The fake client and how many files each call asked about.
 */
function fakeOctokit(histories, { failRepo } = {}) {
  const calls = [];
  const octokit = {
    graphql: async (_query, variables) => {
      const data = {};
      const errors = [];
      let i = 0;
      while (`o${i}` in variables) {
        const key = `${variables[`o${i}`]}/${variables[`n${i}`]}/${variables[`p${i}`]}`;
        if (variables[`n${i}`] === failRepo) {
          data[`f${i}`] = null;
          errors.push({ type: "NOT_FOUND" });
        } else {
          const dates = histories[key] ?? [];
          const cursor = variables[`c${i}`];
          const from = cursor ? Number(cursor.split(" ")[1]) + 1 : 0;
          data[`f${i}`] = {
            defaultBranchRef: {
              target: {
                oid: "headsha",
                history: {
                  totalCount: dates.length,
                  nodes: dates.slice(from, from + 1).map((d) => ({ committedDate: d })),
                },
              },
            },
          };
        }
        i++;
      }
      calls.push(i);
      if (errors.length) throw Object.assign(new Error("partial"), { data, errors });
      return data;
    },
  };
  return { octokit, calls };
}

test("gets the newest and oldest commit dates", async () => {
  const file = { owner: "a", repo: "r", path: ".all-contributorsrc" };
  const { octokit } = fakeOctokit({
    "a/r/.all-contributorsrc": ["2024-03-01", "2023-02-01", "2022-01-01"],
  });
  const dates = await getFileDates(octokit, [file]);
  assert.deepEqual(dates.get(file), {
    createdAt: "2022-01-01",
    lastUpdatedAt: "2024-03-01",
  });
});

test("a file with one commit needs only one call", async () => {
  const file = { owner: "a", repo: "r", path: "x" };
  const { octokit, calls } = fakeOctokit({ "a/r/x": ["2024-01-01"] });
  const dates = await getFileDates(octokit, [file]);
  assert.deepEqual(dates.get(file), {
    createdAt: "2024-01-01",
    lastUpdatedAt: "2024-01-01",
  });
  assert.deepEqual(calls, [1]);
});

test(`asks about ${BATCH_SIZE} files per call`, async () => {
  const files = Array.from({ length: BATCH_SIZE + 10 }, (_, i) => ({
    owner: "a",
    repo: "r",
    path: `f${i}`,
  }));
  const histories = Object.fromEntries(
    files.map((f) => [`a/r/${f.path}`, ["2024-01-02", "2024-01-01"]])
  );
  const { octokit, calls } = fakeOctokit(histories);
  const dates = await getFileDates(octokit, files);
  assert.equal(dates.size, files.length);
  // two rounds per batch
  assert.deepEqual(calls, [BATCH_SIZE, BATCH_SIZE, 10, 10]);
});

test("skips missing repos and keeps the others", async () => {
  const good = { owner: "a", repo: "r", path: "x" };
  const gone = { owner: "a", repo: "gone", path: "x" };
  const { octokit } = fakeOctokit(
    { "a/r/x": ["2024-02-01", "2024-01-01"] },
    { failRepo: "gone" }
  );
  const dates = await getFileDates(octokit, [good, gone]);
  assert.equal(dates.has(gone), false);
  assert.equal(dates.get(good)?.createdAt, "2024-01-01");
});
