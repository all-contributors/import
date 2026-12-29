import type { Octokit } from 'octokit';
import pino from 'pino';
import { describe, expect, it } from 'vitest';

import { type CodeSearchResult, searchSourceFiles } from './search-source-files.ts';

/**
 * Make a fake client whose search results come from a list of file sizes.
 *
 * @param sizes - The size in bytes of each fake file.
 * @returns The fake client and the queries it saw.
 */
function fakeOctokit(sizes: number[]): { octokit: Octokit; queries: string[] } {
  const queries: string[] = [];
  const inRange = (q: string) => {
    const [, low, high] = (/size:(\d+)\.\.(\d+)/.exec(q) ?? []).map(Number);
    return sizes
      .map((size, i) => ({ size, path: `file-${String(i)}` }))
      .filter((f) => f.size >= low && f.size <= high);
  };
  const octokit = {
    request: (_route: string, { q }: { q: string }) => {
      queries.push(q);
      return Promise.resolve({ data: { total_count: inRange(q).length } });
    },
    paginate: {
      // eslint-disable-next-line @typescript-eslint/require-await -- async like the real iterator
      iterator: async function* (_route: string, { q }: { q: string }) {
        const files = inRange(q);
        for (let i = 0; i < files.length; i += 100) {
          yield { data: files.slice(i, i + 100) };
        }
      },
    },
  };
  return { octokit: octokit as unknown as Octokit, queries };
}

const silent = pino({ level: 'silent' });

/**
 * Collect every result from the search into a list.
 *
 * @param octokit - The fake client.
 * @returns All results.
 */
async function collect(octokit: Octokit): Promise<CodeSearchResult[]> {
  const results: CodeSearchResult[] = [];
  for await (const result of searchSourceFiles(octokit, silent)) results.push(result);
  return results;
}

describe(searchSourceFiles, () => {
  it('returns every file once when there are more than 1,000', async () => {
    const sizes = Array.from({ length: 2500 }, (_, i) => 200 + (i % 3000));
    const { octokit, queries } = fakeOctokit(sizes);

    const results = await collect(octokit);

    expect(results).toHaveLength(2500);
    expect(new Set(results.map((r) => r.path)).size).toBe(2500);
    expect(queries.length, 'the range was split').toBeGreaterThan(1);
  });

  it('makes a single query when everything fits', async () => {
    const { octokit, queries } = fakeOctokit([100, 200, 300]);

    const results = await collect(octokit);

    expect(results).toHaveLength(3);
    expect(queries).toHaveLength(1);
  });
});
