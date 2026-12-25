// @ts-check

/** How many files to ask about in one GraphQL request. */
export const BATCH_SIZE = 50;

/**
 * @typedef {object} FileRef
 * @property {string} owner - The repository owner's login.
 * @property {string} repo - The repository name.
 * @property {string} path - The file's path in the repository.
 */

/**
 * @typedef {object} FileDates
 * @property {string} createdAt - Date of the file's oldest commit, or "" if it couldn't be read.
 * @property {string} lastUpdatedAt - Date of the file's newest commit.
 */

/**
 * Build one GraphQL query that asks about many files at once.
 *
 * Each file gets its own alias (f0, f1, ...) and its own variables, so
 * names and paths never need escaping. With `after`, each file's history
 * starts at that cursor instead of at the newest commit.
 *
 * @param {number} count - How many files the query covers.
 * @param {boolean} withCursor - Whether each file takes an `after` cursor.
 * @returns {string} The GraphQL query.
 */
function buildQuery(count, withCursor) {
  const variables = [];
  const fields = [];
  for (let i = 0; i < count; i++) {
    variables.push(`$o${i}: String!`, `$n${i}: String!`, `$p${i}: String!`);
    if (withCursor) variables.push(`$c${i}: String`);
    const after = withCursor ? `, after: $c${i}` : "";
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
  return `query (${variables.join(", ")}) {${fields.join("")}\n}`;
}

/**
 * Run a query and return its data, even when some files failed.
 *
 * GraphQL returns data for the files it found and an error for each one it
 * didn't (a deleted or private repo, say). Octokit throws in that case, but
 * the error still carries the partial data.
 *
 * @param {any} octokit - An authenticated client.
 * @param {string} query - The GraphQL query.
 * @param {Record<string, string>} variables - The query's variables.
 * @returns {Promise<Record<string, any>>} The data, one key per alias.
 * @throws When the request fails and returns no data at all.
 */
async function runQuery(octokit, query, variables) {
  try {
    return await octokit.graphql(query, variables);
  } catch (error) {
    if (error.data) return error.data;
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
 * @param {any} octokit - An authenticated client.
 * @param {FileRef[]} files - The files to look up.
 * @returns {Promise<Map<FileRef, FileDates>>} Dates for each file found.
 * @example
 * const dates = await getFileDates(octokit, [
 *   { owner: "codsen", repo: "codsen", path: ".all-contributorsrc" },
 * ]);
 * for (const [file, { createdAt, lastUpdatedAt }] of dates) { ... }
 */
export async function getFileDates(octokit, files) {
  /** @type {Map<FileRef, FileDates>} */
  const result = new Map();

  for (let start = 0; start < files.length; start += BATCH_SIZE) {
    const batch = files.slice(start, start + BATCH_SIZE);

    // round 1: newest commit and commit count
    const variables = {};
    batch.forEach((file, i) => {
      variables[`o${i}`] = file.owner;
      variables[`n${i}`] = file.repo;
      variables[`p${i}`] = file.path;
    });
    const newest = await runQuery(octokit, buildQuery(batch.length, false), variables);

    /** @type {{ file: FileRef, oid: string, count: number }[]} */
    const needOldest = [];
    batch.forEach((file, i) => {
      const commit = newest?.[`f${i}`]?.defaultBranchRef?.target;
      const history = commit?.history;
      const lastUpdatedAt = history?.nodes?.[0]?.committedDate;
      if (!lastUpdatedAt) return;

      // with one commit, the newest commit is also the oldest
      const oneCommit = history.totalCount === 1;
      result.set(file, { createdAt: oneCommit ? lastUpdatedAt : "", lastUpdatedAt });
      if (!oneCommit) {
        needOldest.push({ file, oid: commit.oid, count: history.totalCount });
      }
    });

    if (needOldest.length === 0) continue;

    // round 2: jump to the oldest commit. A history cursor is
    // "<commit sha> <index>", and `after` returns the item after that index.
    const cursorVariables = {};
    needOldest.forEach(({ file, oid, count }, i) => {
      cursorVariables[`o${i}`] = file.owner;
      cursorVariables[`n${i}`] = file.repo;
      cursorVariables[`p${i}`] = file.path;
      cursorVariables[`c${i}`] = `${oid} ${count - 2}`;
    });
    const oldest = await runQuery(
      octokit,
      buildQuery(needOldest.length, true),
      cursorVariables
    );

    needOldest.forEach(({ file }, i) => {
      const createdAt =
        oldest?.[`f${i}`]?.defaultBranchRef?.target?.history?.nodes?.[0]
          ?.committedDate;
      if (createdAt) result.get(file).createdAt = createdAt;
    });
  }

  return result;
}
