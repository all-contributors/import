// @ts-check

/**
 * Check whether an error means GitHub has blocked access to a repo.
 *
 * GitHub returns 403 with a `block` object for repos it has disabled, for
 * example for a terms-of-service violation.
 *
 * @param {any} error - An error from an octokit request.
 * @returns {boolean} true if the repo is blocked.
 */
export function isBlockedError(error) {
  return error?.status === 403 && Boolean(error.response?.data?.block);
}

/**
 * Find out why a source file is missing: its repo is gone or blocked, or only the file is.
 *
 * Call this after the file itself returned 404 (or a blocked 403). It makes
 * one more request, for the repo.
 *
 * @param {any} octokit - An authenticated client.
 * @param {{ owner: string, repo: string }} sourceFile - The missing file's repo.
 * @returns {Promise<"deleted" | "blocked" | "file-removed">} `deleted` if the repo returns 404, `blocked` if GitHub blocked it, otherwise `file-removed`.
 * @throws Any other error, such as a rate limit.
 * @example
 * await getRemovedReason(octokit, { owner: "jane", repo: "gone-repo" });
 * // "deleted"
 */
export async function getRemovedReason(octokit, { owner, repo }) {
  try {
    await octokit.request("GET /repos/{owner}/{repo}", { owner, repo });
    return "file-removed";
  } catch (error) {
    if (error.status === 404) return "deleted";
    if (isBlockedError(error)) return "blocked";
    throw error;
  }
}
