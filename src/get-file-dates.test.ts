import type { Octokit } from 'octokit';
import { describe, expect, it } from 'vitest';

import { BATCH_SIZE, getFileDates } from './get-file-dates.ts';

/**
 * Make a fake client whose files have the given commit dates.
 *
 * Each file's history is newest first, like GitHub's. The client reads
 * `after` cursors ("<sha> <index>") the way GitHub does.
 *
 * @param histories - Commit dates by "owner/repo/path".
 * @param options - Options.
 * @param options.failRepo - A repo name to treat as missing.
 * @returns The fake client and how many files each call asked about.
 */
function fakeOctokit(
  histories: Record<string, string[]>,
  { failRepo }: { failRepo?: string } = {},
): { calls: number[]; octokit: Octokit } {
  const calls: number[] = [];
  const octokit = {
    graphql: (_query: string, variables: Record<string, string>) => {
      const data: Record<string, unknown> = {};
      const errors: { type: string }[] = [];
      let count = 0;
      while (`o${String(count)}` in variables) {
        const i = String(count);
        const key = `${variables[`o${i}`]}/${variables[`n${i}`]}/${variables[`p${i}`]}`;
        if (variables[`n${i}`] === failRepo) {
          data[`f${i}`] = null;
          errors.push({ type: 'NOT_FOUND' });
        } else {
          const dates = histories[key] ?? [];
          const cursor = variables[`c${i}`];
          const from = cursor ? Number(cursor.split(' ')[1]) + 1 : 0;
          data[`f${i}`] = {
            defaultBranchRef: {
              target: {
                oid: 'headsha',
                history: {
                  totalCount: dates.length,
                  nodes: dates.slice(from, from + 1).map((d) => ({ committedDate: d })),
                },
              },
            },
          };
        }
        count++;
      }
      calls.push(count);
      if (errors.length) {
        return Promise.reject(Object.assign(new Error('partial'), { data, errors }));
      }
      return Promise.resolve(data);
    },
  };
  return { calls, octokit: octokit as unknown as Octokit };
}

describe(getFileDates, () => {
  it('gets the newest and oldest commit dates', async () => {
    const file = { owner: 'a', repo: 'r', path: '.all-contributorsrc' };
    const { octokit } = fakeOctokit({
      'a/r/.all-contributorsrc': ['2024-03-01', '2023-02-01', '2022-01-01'],
    });
    const dates = await getFileDates(octokit, [file]);
    expect(dates.get(file)).toEqual({
      createdAt: '2022-01-01',
      lastUpdatedAt: '2024-03-01',
    });
  });

  it('needs only one call for a file with one commit', async () => {
    const file = { owner: 'a', repo: 'r', path: 'x' };
    const { octokit, calls } = fakeOctokit({ 'a/r/x': ['2024-01-01'] });
    const dates = await getFileDates(octokit, [file]);
    expect(dates.get(file)).toEqual({
      createdAt: '2024-01-01',
      lastUpdatedAt: '2024-01-01',
    });
    expect(calls).toEqual([1]);
  });

  it(`asks about ${String(BATCH_SIZE)} files per call`, async () => {
    const files = Array.from({ length: BATCH_SIZE + 10 }, (_, i) => ({
      owner: 'a',
      repo: 'r',
      path: `f${String(i)}`,
    }));
    const histories = Object.fromEntries(
      files.map((f) => [`a/r/${f.path}`, ['2024-01-02', '2024-01-01']]),
    );
    const { octokit, calls } = fakeOctokit(histories);
    const dates = await getFileDates(octokit, files);
    expect(dates.size).toBe(files.length);
    // two rounds per batch
    expect(calls).toEqual([BATCH_SIZE, BATCH_SIZE, 10, 10]);
  });

  it('skips missing repos and keeps the others', async () => {
    const good = { owner: 'a', repo: 'r', path: 'x' };
    const gone = { owner: 'a', repo: 'gone', path: 'x' };
    const { octokit } = fakeOctokit(
      { 'a/r/x': ['2024-02-01', '2024-01-01'] },
      { failRepo: 'gone' },
    );
    const dates = await getFileDates(octokit, [good, gone]);
    expect(dates.has(gone)).toBe(false);
    expect(dates.get(good)?.createdAt).toBe('2024-01-01');
  });
});
