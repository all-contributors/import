import type { Octokit } from 'octokit';

/** How many files to ask about in one GraphQL request. */
export const BATCH_SIZE = 50;

/** Which file, in which repo. */
export interface FileRef {
  owner: string;
  path: string;
  repo: string;
}

/** When a file was first and last committed. */
export interface FileDates {
  /** Date of the file's oldest commit. Null if it couldn't be read. */
  createdAt: string | null;
  /** Date of the file's newest commit. */
  lastUpdatedAt: string;
}

/** The query's answer for each file, by alias (f0, f1, ...). Null if the repo can't be read. */
type QueryData = Record<string, RepositoryHistory | null | undefined>;

interface RepositoryHistory {
  defaultBranchRef: {
    target: {
      history: { nodes: { committedDate: string }[]; totalCount: number };
      oid: string;
    };
  } | null;
}

/**
 * Build one GraphQL query that asks about many files at once.
 *
 * Each file gets its own alias (f0, f1, ...) and its own variables, so
 * names and paths never need escaping. With `after`, each file's history
 * starts at that cursor instead of at the newest commit.
 *
 * @param count - How many files the query covers.
 * @param withCursor - Whether each file takes an `after` cursor.
 * @returns The GraphQL query.
 */
function buildQuery(count: number, withCursor: boolean): string {
  const variables: string[] = [];
  const fields: string[] = [];
  for (let index = 0; index < count; index++) {
    const i = String(index);
    variables.push(`$o${i}: String!`, `$n${i}: String!`, `$p${i}: String!`);
    if (withCursor) variables.push(`$c${i}: String`);
    const after = withCursor ? `, after: $c${i}` : '';
    fields.push(`
      f${i}: repository(owner: $o${i}, name: $n${i}) {
        defaultBranchRef {
          target {
            ... on Commit {
              oid
              history(path: $p${i}, first: 1${after}) {
                totalCount
                nodes { committedDate }
              }
            }
          }
        }
      }`);
  }
  return `query (${variables.join(', ')}) {${fields.join('')}\n}`;
}

/**
 * Run a query and return its data, even when some files failed.
 *
 * GraphQL returns data for the files it found and an error for each one it
 * didn't (a deleted or private repo, say). Octokit throws in that case, but
 * the error still carries the partial data.
 *
 * @param octokit - An authenticated client.
 * @param query - The GraphQL query.
 * @param variables - The query's variables.
 * @returns The data, one key per alias.
 * @throws When the request fails and returns no data at all.
 */
async function runQuery(
  octokit: Octokit,
  query: string,
  variables: Record<string, string>,
): Promise<QueryData> {
  try {
    return await octokit.graphql<QueryData>(query, variables);
  } catch (error) {
    const { data } = error as { data?: QueryData };
    if (data) return data;
    throw error;
  }
}

/**
 * Get when each file was first committed and last committed.
 *
 * Asks about up to 50 files per request, in two rounds. The first round
 * gets each file's newest commit and its total commit count. The second
 * jumps straight to the oldest commit with the cursor "<head sha> <count - 2>",
 * so no file's full history is loaded. Files with one commit skip the
 * second round. About 2 requests per 50 files.
 *
 * Dates are commit dates on the default branch. Files that can't be read
 * (deleted, private, or no commits) are left out of the result.
 *
 * @param octokit - An authenticated client.
 * @param files - The files to look up.
 * @returns Dates for each file found.
 * @example
 * const dates = await getFileDates(octokit, [
 *   { owner: "codsen", repo: "codsen", path: ".all-contributorsrc" },
 * ]);
 * for (const [file, { createdAt, lastUpdatedAt }] of dates) { ... }
 */
export async function getFileDates<File extends FileRef>(
  octokit: Octokit,
  files: File[],
): Promise<Map<File, FileDates>> {
  const result = new Map<File, FileDates>();

  for (let start = 0; start < files.length; start += BATCH_SIZE) {
    const batch = files.slice(start, start + BATCH_SIZE);

    // round 1: newest commit and commit count
    const variables: Record<string, string> = {};
    batch.forEach((file, i) => {
      variables[`o${String(i)}`] = file.owner;
      variables[`n${String(i)}`] = file.repo;
      variables[`p${String(i)}`] = file.path;
    });
    const newest = await runQuery(octokit, buildQuery(batch.length, false), variables);

    const needOldest: { count: number; dates: FileDates; file: File; oid: string }[] = [];
    batch.forEach((file, i) => {
      const commit = newest[`f${String(i)}`]?.defaultBranchRef?.target;
      const lastUpdatedAt = commit?.history.nodes.at(0)?.committedDate;
      if (!commit || !lastUpdatedAt) return;

      // with one commit, the newest commit is also the oldest
      const oneCommit = commit.history.totalCount === 1;
      const dates: FileDates = { createdAt: oneCommit ? lastUpdatedAt : null, lastUpdatedAt };
      result.set(file, dates);
      if (!oneCommit) {
        needOldest.push({ count: commit.history.totalCount, dates, file, oid: commit.oid });
      }
    });

    if (needOldest.length === 0) continue;

    // round 2: jump to the oldest commit. A history cursor is
    // "<commit sha> <index>", and `after` returns the item after that index.
    const cursorVariables: Record<string, string> = {};
    needOldest.forEach(({ file, oid, count }, i) => {
      cursorVariables[`o${String(i)}`] = file.owner;
      cursorVariables[`n${String(i)}`] = file.repo;
      cursorVariables[`p${String(i)}`] = file.path;
      cursorVariables[`c${String(i)}`] = `${oid} ${String(count - 2)}`;
    });
    const oldest = await runQuery(octokit, buildQuery(needOldest.length, true), cursorVariables);

    needOldest.forEach(({ dates }, i) => {
      const createdAt =
        oldest[`f${String(i)}`]?.defaultBranchRef?.target.history.nodes.at(0)?.committedDate;
      if (createdAt) dates.createdAt = createdAt;
    });
  }

  return result;
}
