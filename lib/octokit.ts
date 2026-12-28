// octokit v5 includes octokit.graphql.paginate, so no extra plugin is needed
import { App, Octokit } from 'octokit';
import pino from 'pino';

const octokitLogger = pino().child({ name: 'octokit' });

export const MAX_RETRY_COUNT = 5;

/** The request that hit a rate limit. */
interface RequestInfo {
  method: string;
  url: string;
}

/** Octokit with the import's user agent, logging and rate-limit retries. */
export const ImportOctokit: typeof Octokit = Octokit.defaults({
  userAgent: 'all-contributors/import',
  log: {
    debug: octokitLogger.debug.bind(octokitLogger),
    info: octokitLogger.info.bind(octokitLogger),
    warn: octokitLogger.warn.bind(octokitLogger),
    error: octokitLogger.error.bind(octokitLogger),
  },
  throttle: {
    onRateLimit: (
      retryAfter: number,
      { method, url }: RequestInfo,
      octokit: Octokit,
      retryCount: number,
    ) => {
      octokit.log.warn(`Request quota exhausted for ${method} ${url}`);

      if (retryCount < MAX_RETRY_COUNT) {
        octokit.log.info(`Retrying after ${String(retryAfter)} seconds!`);
        return true;
      }
    },
    onSecondaryRateLimit: (
      retryAfter: number,
      { method, url }: RequestInfo,
      octokit: Octokit,
      retryCount: number,
    ) => {
      octokit.log.warn(`SecondaryRateLimit detected for ${method} ${url}`);

      if (retryCount < MAX_RETRY_COUNT) {
        octokit.log.info(`Retrying after ${String(retryAfter)} seconds!`);
        return true;
      }
    },
  },
});

/** The import GitHub App, using ImportOctokit. */
const ImportApp: typeof App = App.defaults({
  log: {
    debug: octokitLogger.debug.bind(octokitLogger),
    info: octokitLogger.info.bind(octokitLogger),
    warn: octokitLogger.warn.bind(octokitLogger),
    error: octokitLogger.error.bind(octokitLogger),
  },
  Octokit: ImportOctokit,
});

export default ImportApp;
