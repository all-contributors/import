// @ts-check

import { checkConfigContent } from "./check-config-content.js";

/**
 * Make the `duplicate_of` value for a file: its repo_id and path.
 *
 * Uses repo_id, not the owner and repo names, because a name can belong to
 * two repo_ids (a repo deleted and recreated) and a repo keeps its id when
 * it's renamed. Note the "/": source-files keys (sourceFilesToUniqueKey)
 * join the same two values with "-".
 *
 * @param {{ repoId: number | string, path: string }} sourceFile - The original file.
 * @returns {string} "repo_id/path".
 * @example
 * duplicateOfValue({ repoId: 123, path: ".all-contributorsrc" }); // "123/.all-contributorsrc"
 */
export function duplicateOfValue(sourceFile) {
  return `${sourceFile.repoId}/${sourceFile.path}`;
}

/**
 * @typedef {object} FileRef
 * @property {number | string} repoId - The repo's GitHub id.
 * @property {string} owner - The repo owner's login.
 * @property {string} repo - The repo's name.
 * @property {string} path - The file's path in the repo.
 */

/**
 * @typedef {object} ShaEntry
 * @property {string} duplicateOf - The first known file with this SHA, as "repo_id/path".
 * @property {Set<string>} repoIds - Every repo_id with a known file of this SHA.
 * @property {Set<string>} names - Every "owner/repo" (lowercase) with a known file of this SHA.
 */

/**
 * Make a checker that tells whether a newly found file is a copy of a known file.
 *
 * A new file is a copy when:
 * - its blob SHA matches a known file,
 * - no known file with that SHA is in the same repo, by repo_id or by
 *   owner/name (a repo that moves its file, or is deleted and recreated,
 *   isn't copying itself), and
 * - its content is a real config (see checkConfigContent): blank templates
 *   and broken files are shared by unrelated repos.
 *
 * The content is fetched only when the first two hold, once per SHA per run.
 * If it can't be fetched, the file isn't treated as a copy, and a warning is
 * logged.
 *
 * @param {any} octokit - An authenticated client.
 * @param {{ warn: (obj: object, msg: string) => void }} logger - Where to log failed lookups.
 * @param {Iterable<FileRef & { lastFileSha?: string }>} knownSourceFiles - Files in source-files.csv.
 * @returns {{ add: (file: FileRef, sha: string | undefined) => void, findDuplicateOf: (file: FileRef, sha: string | undefined) => Promise<string | null> }}
 *   `add` records a file kept in source-files.csv during the run, so later
 *   copies point to it; `findDuplicateOf` returns the original's
 *   `duplicate_of` value, or null if the file isn't a copy.
 * @example
 * const finder = createDuplicateFinder(octokit, logger, Object.values(knownSourceFiles));
 * const duplicateOf = await finder.findDuplicateOf(newFile, searchResult.sha);
 * if (!duplicateOf) finder.add(newFile, searchResult.sha);
 */
export function createDuplicateFinder(octokit, logger, knownSourceFiles) {
  /** @type {Map<string, ShaEntry>} */
  const bySha = new Map();
  /** Whether each SHA's content is a real config, so it's fetched once. @type {Map<string, boolean>} */
  const isConfigBySha = new Map();

  /**
   * Record a file kept in source-files.csv under its SHA.
   *
   * @param {FileRef} file - The file.
   * @param {string | undefined} sha - Its blob SHA; files without one are skipped.
   * @returns {void}
   */
  function add(file, sha) {
    if (!sha) return;
    let entry = bySha.get(sha);
    if (!entry) {
      entry = { duplicateOf: duplicateOfValue(file), repoIds: new Set(), names: new Set() };
      bySha.set(sha, entry);
    }
    entry.repoIds.add(String(file.repoId));
    entry.names.add(`${file.owner}/${file.repo}`.toLowerCase());
  }

  for (const file of knownSourceFiles) add(file, file.lastFileSha);

  /**
   * Check whether a file's blob is a real config, fetching it once per SHA.
   *
   * @param {FileRef} file - The file, used for the repo to fetch the blob from.
   * @param {string} sha - Its blob SHA.
   * @returns {Promise<boolean>} True if the content is a real config.
   */
  async function isRealConfig(file, sha) {
    const cached = isConfigBySha.get(sha);
    if (cached !== undefined) return cached;
    let text;
    try {
      const { data } = await octokit.request("GET /repos/{owner}/{repo}/git/blobs/{file_sha}", {
        owner: file.owner,
        repo: file.repo,
        file_sha: sha,
      });
      const encoding = data.encoding === "base64" ? "base64" : "utf8";
      text = Buffer.from(data.content, encoding).toString("utf8");
    } catch (error) {
      // not cached: another file with this SHA may be readable
      logger.warn(
        { owner: file.owner, repo: file.repo, sha, status: error?.status },
        "Couldn't read the file to check for a copy; adding it as a new file"
      );
      return false;
    }
    const isConfig = checkConfigContent(text) === null;
    isConfigBySha.set(sha, isConfig);
    return isConfig;
  }

  /**
   * Return the original a new file copies, or null if it isn't a copy.
   *
   * @param {FileRef} file - The newly found file.
   * @param {string | undefined} sha - Its blob SHA, from the search result.
   * @returns {Promise<string | null>} The original's `duplicate_of` value, or null.
   */
  async function findDuplicateOf(file, sha) {
    if (!sha) return null;
    const entry = bySha.get(sha);
    if (!entry) return null;
    if (entry.repoIds.has(String(file.repoId))) return null;
    if (entry.names.has(`${file.owner}/${file.repo}`.toLowerCase())) return null;
    return (await isRealConfig(file, sha)) ? entry.duplicateOf : null;
  }

  return { add, findDuplicateOf };
}
