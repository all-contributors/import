import type { Octokit } from 'octokit';

import { checkConfigContent } from './check-config-content.ts';
import type { SourceFile } from './source-file.ts';

/**
 * Make the `duplicate_of` value for a file: its repo_id and path.
 *
 * Uses repo_id, not the owner and repo names, because a name can belong to
 * two repo_ids (a repo deleted and recreated) and a repo keeps its id when
 * it's renamed. Note the "/": source-files keys (sourceFilesToUniqueKey)
 * join the same two values with "-".
 *
 * @param sourceFile - The original file.
 * @returns "repo_id/path".
 * @example
 * duplicateOfValue({ repoId: 123, path: ".all-contributorsrc" }); // "123/.all-contributorsrc"
 */
export function duplicateOfValue(sourceFile: Pick<SourceFile, 'path' | 'repoId'>): string {
  return `${String(sourceFile.repoId)}/${sourceFile.path}`;
}

/** Which file, in which repo. */
export type FileRef = Pick<SourceFile, 'owner' | 'path' | 'repo' | 'repoId'>;

/** Tells whether newly found files are copies of known ones. */
export interface DuplicateFinder {
  /** Record a file kept in source-files.csv during the run, so later copies point to it. */
  add: (file: FileRef, sha: string | undefined) => void;
  /** Return the original's `duplicate_of` value, or null if the file isn't a copy. */
  findDuplicateOf: (file: FileRef, sha: string | undefined) => Promise<string | null>;
}

interface ShaEntry {
  /** The first known file with this SHA, as "repo_id/path". */
  duplicateOf: string;
  /** Every "owner/repo" (lowercase) with a known file of this SHA. */
  names: Set<string>;
  /** Every repo_id with a known file of this SHA. */
  repoIds: Set<string>;
}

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
 * @param octokit - An authenticated client.
 * @param logger - Where to log failed lookups.
 * @param knownSourceFiles - Files in source-files.csv.
 * @returns The checker.
 * @example
 * const finder = createDuplicateFinder(octokit, logger, Object.values(knownSourceFiles));
 * const duplicateOf = await finder.findDuplicateOf(newFile, searchResult.sha);
 * if (!duplicateOf) finder.add(newFile, searchResult.sha);
 */
export function createDuplicateFinder(
  octokit: Octokit,
  logger: { warn: (obj: object, msg: string) => void },
  knownSourceFiles: Iterable<FileRef & { lastFileSha?: string }>,
): DuplicateFinder {
  const bySha = new Map<string, ShaEntry>();
  /** Whether each SHA's content is a real config, so it's fetched once. */
  const isConfigBySha = new Map<string, boolean>();

  /**
   * Record a file kept in source-files.csv under its SHA.
   *
   * @param file - The file.
   * @param sha - Its blob SHA; files without one are skipped.
   */
  function add(file: FileRef, sha: string | undefined): void {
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
   * @param file - The file, used for the repo to fetch the blob from.
   * @param sha - Its blob SHA.
   * @returns True if the content is a real config.
   */
  async function isRealConfig(file: FileRef, sha: string): Promise<boolean> {
    const cached = isConfigBySha.get(sha);
    if (cached !== undefined) return cached;
    let text: string;
    try {
      const { data } = await octokit.request('GET /repos/{owner}/{repo}/git/blobs/{file_sha}', {
        owner: file.owner,
        repo: file.repo,
        file_sha: sha,
      });
      const encoding = data.encoding === 'base64' ? 'base64' : 'utf8';
      text = Buffer.from(data.content, encoding).toString('utf8');
    } catch (error) {
      // not cached: another file with this SHA may be readable
      logger.warn(
        { owner: file.owner, repo: file.repo, sha, status: (error as { status?: number }).status },
        "Couldn't read the file to check for a copy; adding it as a new file",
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
   * @param file - The newly found file.
   * @param sha - Its blob SHA, from the search result.
   * @returns The original's `duplicate_of` value, or null.
   */
  async function findDuplicateOf(file: FileRef, sha: string | undefined): Promise<string | null> {
    if (!sha) return null;
    const entry = bySha.get(sha);
    if (!entry) return null;
    if (entry.repoIds.has(String(file.repoId))) return null;
    if (entry.names.has(`${file.owner}/${file.repo}`.toLowerCase())) return null;
    return (await isRealConfig(file, sha)) ? entry.duplicateOf : null;
  }

  return { add, findDuplicateOf };
}
