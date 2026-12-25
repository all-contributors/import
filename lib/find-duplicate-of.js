// @ts-check

import { checkConfigContent } from "./check-config-content.js";

/**
 * Make the `duplicate_of` value for a file: its repo_id and path.
 *
 * Uses repo_id, not the owner and repo names, because a name can belong to
 * two repo_ids (a repo deleted and recreated) and a repo keeps its id when
 * it's renamed.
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
 * Index known source files by blob SHA, so a new file can be matched to one it copies.
 *
 * If several known files share a SHA, the first one listed is used.
 *
 * @param {Iterable<{ repoId: number | string, path: string, lastFileSha?: string }>} sourceFiles - Known source files.
 * @returns {Map<string, string>} The `duplicate_of` value of a file with each SHA, by SHA.
 */
export function indexBySha(sourceFiles) {
  const bySha = new Map();
  for (const sourceFile of sourceFiles) {
    const sha = sourceFile.lastFileSha;
    if (sha && !bySha.has(sha)) bySha.set(sha, duplicateOfValue(sourceFile));
  }
  return bySha;
}

/**
 * Check whether a newly found file is a copy of a known file.
 *
 * A file is a copy when its blob SHA matches a known file and its content is
 * a real config (see checkConfigContent). Blank templates and broken files
 * with a matching SHA aren't copies: unrelated repos share them. The content
 * is only fetched when the SHA matches, so most new files cost no request.
 * If the content can't be fetched, the file isn't treated as a copy.
 *
 * @param {any} octokit - An authenticated client.
 * @param {{ owner: string, repo: string }} sourceFile - The new file's repo.
 * @param {string} sha - The new file's blob SHA, from the search result.
 * @param {Map<string, string>} knownBySha - From indexBySha.
 * @returns {Promise<string | null>} The original's `duplicate_of` value, or null if it isn't a copy.
 * @example
 * const original = await findDuplicateOf(octokit, { owner: "jane", repo: "site" }, sha, indexBySha(files));
 */
export async function findDuplicateOf(octokit, sourceFile, sha, knownBySha) {
  const original = knownBySha.get(sha);
  if (!original) return null;

  let text = null;
  try {
    const { data } = await octokit.request("GET /repos/{owner}/{repo}/git/blobs/{file_sha}", {
      owner: sourceFile.owner,
      repo: sourceFile.repo,
      file_sha: sha,
    });
    text = Buffer.from(data.content, data.encoding === "base64" ? "base64" : "utf8").toString("utf8");
  } catch {
    return null;
  }

  return checkConfigContent(text) === null ? original : null;
}
