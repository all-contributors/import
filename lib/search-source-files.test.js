// @ts-check

import { test } from "node:test";
import assert from "node:assert/strict";

import pino from "pino";

import { searchSourceFiles } from "./search-source-files.js";

/**
 * Make a fake client whose search results come from a list of file sizes.
 *
 * @param {number[]} sizes - The size in bytes of each fake file.
 * @returns {{ octokit: any, queries: string[] }} The fake client and the queries it saw.
 */
function fakeOctokit(sizes) {
  const queries = [];
  const inRange = (q) => {
    const [, low, high] = q.match(/size:(\d+)\.\.(\d+)/).map(Number);
    return sizes
      .map((size, i) => ({ size, path: `file-${i}` }))
      .filter((f) => f.size >= low && f.size <= high);
  };
  const octokit = {
    request: async (_route, { q }) => {
      queries.push(q);
      return { data: { total_count: inRange(q).length } };
    },
    paginate: {
      iterator: async function* (_route, { q }) {
        const files = inRange(q);
        for (let i = 0; i < files.length; i += 100) {
          yield { data: files.slice(i, i + 100) };
        }
      },
    },
  };
  return { octokit, queries };
}

const silent = pino({ level: "silent" });

/**
 * Collect every result from the search into a list.
 *
 * @param {any} octokit - The fake client.
 * @returns {Promise<any[]>} All results.
 */
async function collect(octokit) {
  const results = [];
  for await (const result of searchSourceFiles(octokit, silent)) results.push(result);
  return results;
}

test("returns every file once when there are more than 1,000", async () => {
  const sizes = Array.from({ length: 2500 }, (_, i) => 200 + (i % 3000));
  const { octokit, queries } = fakeOctokit(sizes);

  const results = await collect(octokit);

  assert.equal(results.length, 2500);
  assert.equal(new Set(results.map((r) => r.path)).size, 2500);
  assert.ok(queries.length > 1, "the range was split");
});

test("makes a single query when everything fits", async () => {
  const { octokit, queries } = fakeOctokit([100, 200, 300]);

  const results = await collect(octokit);

  assert.equal(results.length, 3);
  assert.equal(queries.length, 1);
});
