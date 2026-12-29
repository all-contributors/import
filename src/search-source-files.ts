import type { Octokit } from 'octokit';
import type { Logger } from 'pino';

/** The parts of a code search result we use. */
export interface CodeSearchResult {
  path: string;
  repository: {
    id: bigint | number;
    name: string;
    owner: { id: bigint | number; login: string };
  };
  /** The file's Git blob hash. */
  sha: string;
}

/** GitHub code search returns at most this many results for one query. */
export const SEARCH_RESULT_LIMIT = 1000;

/** GitHub doesn't index files larger than this many bytes. */
export const MAX_INDEXED_FILE_SIZE = 384_000;

const BASE_QUERY = 'filename:all-contributorsrc';

/**
 * Find every indexed .all-contributorsrc file, past the 1,000-result cap.
 *
 * Code search can't filter by date, but it can filter by file size. This
 * asks how many files fall in a size range; if it's more than 1,000, it
 * splits the range in half and tries each half, until every range fits.
 * Ranges don't overlap, so each file is returned once.
 *
 * @param octokit - An authenticated client.
 * @param logger - Where to log progress.
 * @param range - The [low, high] file size in bytes to search.
 * @returns Code search results, one per file.
 * @example
 * for await (const result of searchSourceFiles(octokit, logger)) {
 *   console.log(result.repository.full_name, result.path);
 * }
 */
export async function* searchSourceFiles(
  octokit: Octokit,
  logger: Logger,
  range: [number, number] = [0, MAX_INDEXED_FILE_SIZE],
): AsyncGenerator<CodeSearchResult> {
  const [low, high] = range;
  const q = `${BASE_QUERY} size:${String(low)}..${String(high)}`;

  // One small request to learn how many files are in this range
  const { data } = await octokit.request('GET /search/code', {
    q,
    per_page: 1,
  });
  const total = data.total_count;
  logger.info({ q, total }, 'search range');

  if (total === 0) return;

  if (total > SEARCH_RESULT_LIMIT && low < high) {
    const middle = Math.floor((low + high) / 2);
    yield* searchSourceFiles(octokit, logger, [low, middle]);
    yield* searchSourceFiles(octokit, logger, [middle + 1, high]);
    return;
  }

  if (total > SEARCH_RESULT_LIMIT) {
    // A single byte size with over 1,000 files can't be split further
    logger.warn({ q, total }, `only the first ${String(SEARCH_RESULT_LIMIT)} results can be read`);
  }

  for await (const response of octokit.paginate.iterator('GET /search/code', {
    q,
    per_page: 100,
  })) {
    yield* response.data;
  }
}
