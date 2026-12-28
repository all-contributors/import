// @ts-check

import { EOL } from "node:os";
import { appendFile, writeFile, mkdir, rm, readFile } from "node:fs/promises";

import pino from "pino";

import { findRepositoryFileEndorsements } from "./lib/find-repository-file-endorsements.js";
import {
  SOURCE_FILES_COLUMNS,
  SOURCE_FILES_PATH,
  REMOVED_FILES_COLUMNS,
  REMOVED_FILES_PATH,
  ENDORSEMENTS_COLUMNS,
  ENDORSEMENTS_PATH,
} from "./lib/constants.ts";
import { endorsementToUniqueKey } from "./lib/endorsement-to-unique-key.js";
import { keepNewEndorsements } from "./lib/keep-new-endorsements.js";
import { sourceFilesToUniqueKey } from "./lib/source-file-to-unique-key.ts";
import { MAX_RETRY_COUNT } from "./lib/octokit.ts";
import { getRemovedReason } from "./lib/get-removed-reason.js";

/**
 * Recheck known .all-contributorsrc files and save their new credits.
 *
 * To search for new files, see scripts/find-config-files.ts.
 *
 * @param {import("octokit").Octokit} octokit - An authenticated client.
 * @param {import("pino").Logger} [logger] - Where to log progress.
 * @returns {Promise<void>}
 */
export default async function run(octokit, logger = pino()) {
  const mainLogger = logger.child({ name: "main" });

  const {
    data: {
      resources: { core },
    },
  } = await octokit.request("GET /rate_limit");
  mainLogger.info(
    { rateLimitRemaining: core.remaining },
    `Current rate limit`
  );

  // we use the `.results` directory to store internal data for debugging
  await rm(".results", { recursive: true, force: true });
  await mkdir(".results", { recursive: true });

  let knownSourceFilesData = await readFile(SOURCE_FILES_PATH, "utf8").catch(
    () => ""
  );
  const currentEndorsementsData = await readFile(
    ENDORSEMENTS_PATH,
    "utf8"
  ).catch(() => "");

  if (!knownSourceFilesData) {
    await writeFile(SOURCE_FILES_PATH, SOURCE_FILES_COLUMNS.join(",") + "\n");
  }
  const removedFilesData = await readFile(REMOVED_FILES_PATH, "utf8").catch(
    () => ""
  );
  if (!removedFilesData) {
    await writeFile(REMOVED_FILES_PATH, REMOVED_FILES_COLUMNS.join(",") + "\n");
  }
  const initialSourceFilesData = await readFile(SOURCE_FILES_PATH, "utf8");
  const initialRemovedFilesData = await readFile(REMOVED_FILES_PATH, "utf8");
  if (!currentEndorsementsData) {
    await writeFile(ENDORSEMENTS_PATH, ENDORSEMENTS_COLUMNS.join(",") + "\n");
  }

  /**
   * @type {Record<string, Required<import(".").SourceFile>>}
   */
  const knownSourceFiles = knownSourceFilesData
    .trim()
    .split("\n")
    .slice(1)
    .reduce((sourceFiles, line) => {
      const lineObject = SOURCE_FILES_COLUMNS.reduce((result, column, i) => {
        result[column] = line.split(",")[i];
        return result;
      }, {});

      const sourceFile = {
        owner: lineObject["owner_login"],
        ownerId: lineObject["owner_id"],
        repo: lineObject["repo_name"],
        repoId: lineObject["repo_id"],
        path: lineObject["path"],
        lastCommitSha: lineObject["last_commit_sha"],
        lastUpdatedAt: lineObject["last_updated_at"],
        lastFileSha: lineObject["last_file_sha"],
        createdAt: lineObject["created_at"],
      };

      const key = sourceFilesToUniqueKey(sourceFile);

      return {
        ...sourceFiles,
        [key]: sourceFile,
      };
    }, {});

  const knownEndorsements = new Set();
  const userIdByLogin = {};

  const endorsementLines = currentEndorsementsData.trim().split("\n").slice(1);

  for (const line of endorsementLines) {
    const lineObject = ENDORSEMENTS_COLUMNS.reduce((result, column, i) => {
      result[column] = line.split(",")[i];
      return result;
    }, {});

    userIdByLogin[lineObject["login"]] = lineObject["user_id"];

    // @ts-expect-error
    knownEndorsements.add(endorsementToUniqueKey(lineObject));
  }

  /** @type {import("./index.js").State} */
  const state = {
    userIdByLogin: {},
    numEndorsements: endorsementLines.length,
    knownSourceFiles,
    knownEndorsements,
  };

  let seq = endorsementLines.length;
  const startSeq = seq + 1;

  const numKnownSourceFiles = Object.keys(knownSourceFiles).length;
  if (numKnownSourceFiles > 0) {
    mainLogger.info(
      `Checking for updates in ${numKnownSourceFiles} known source files`
    );
  } else {
    mainLogger.info(`No known source files found in ${SOURCE_FILES_PATH}`);
  }

  // iterate through all known source files and load only new changes
  for (const sourceFile of Object.values(knownSourceFiles)) {
    const sourceFileLogger = mainLogger.child({
      owner: sourceFile.owner,
      repo: sourceFile.repo,
      path: sourceFile.path,
      lastCommitSha: sourceFile.lastCommitSha,
      lastUpdatedAt: sourceFile.lastUpdatedAt,
      lastFileSha: sourceFile.lastFileSha,
    });

    const uniqueLineMatchString = `${sourceFile.repoId},${sourceFile.repo},${sourceFile.path},${sourceFile.lastCommitSha}`;

    // GET (not HEAD) so the response body has the file's blob `sha`
    const checkResponse = await octokit
      .request("GET /repos/{owner}/{repo}/contents/{path}", {
        owner: sourceFile.owner,
        repo: sourceFile.repo,
        path: sourceFile.path,
      })
      .catch((error) => {
        if (error.status === 404) {
          return;
        }

        // https://github.com/all-contributors/import/issues/25
        if (
          error.status === 403 &&
          error.request.request.retryCount !== MAX_RETRY_COUNT
        ) {
          sourceFileLogger.warn(
            `403 error that is not rate limiting. See https://github.com/all-contributors/import/issues/25. Ignoring.`
          );
          return;
        }

        throw error;
      });

    if (!checkResponse) {
      // Move the line from source-files.csv to removed-files.csv. Look up the
      // reason and write removed-files.csv first: if anything fails, the line
      // is in both files rather than lost from both.
      const removedReason = await getRemovedReason(octokit, sourceFile);
      const removedAt = new Date().toISOString();
      const removedLineRegex = new RegExp(`.*${uniqueLineMatchString}.*\\n`, "gm");
      const removedLines = knownSourceFilesData.match(removedLineRegex) ?? [];
      for (const line of removedLines) {
        await appendFile(
          REMOVED_FILES_PATH,
          `${line.trimEnd()},${removedAt},${removedReason},\n`
        );
      }
      knownSourceFilesData = knownSourceFilesData.replace(removedLineRegex, "");
      await writeFile(SOURCE_FILES_PATH, knownSourceFilesData);
      sourceFileLogger.info(
        `Source file no longer exists (${removedReason}), moved to ${REMOVED_FILES_PATH}`
      );
      continue;
    }

    // A file with no last_commit_sha was added by the Find workflow and its
    // history was never loaded. Otherwise compare its Git blob hash with the
    // one saved last time.
    const hasChanges =
      !sourceFile.lastCommitSha ||
      // @ts-expect-error - a file path returns one object, not a directory list
      checkResponse.data.sha !== sourceFile.lastFileSha;

    if (!hasChanges) {
      sourceFileLogger.info(`No new changes found`);
      continue;
    }

    const result = await findRepositoryFileEndorsements(
      octokit,
      mainLogger,
      state,
      sourceFile
    );

    if (!result) {
      continue;
    }

    const { endorsements, lastCommitSha, lastUpdatedAt, lastFileSha, createdAt } =
      result;

    const updateFileShaRegex = new RegExp(`${uniqueLineMatchString}[^\\n]+`);

    // update source files file with new last commit sha
    knownSourceFilesData = knownSourceFilesData.replace(
      updateFileShaRegex,
      // rebuild the row so last_commit_sha gets the new value, not the old one
      `${sourceFile.repoId},${sourceFile.repo},${sourceFile.path},${lastCommitSha},${lastUpdatedAt},${lastFileSha},${sourceFile.createdAt || createdAt || ""}`
    );
    await writeFile(SOURCE_FILES_PATH, knownSourceFilesData);

    // save the dates above even when the file has no credits, so its
    // full history isn't reloaded on every run
    if (endorsements.length === 0) {
      continue;
    }

    if (lastCommitSha === sourceFile.lastCommitSha) {
      sourceFileLogger.info(`No new changes found`);

      continue;
    }

    // drop contributions already in the data (see keep-new-endorsements.js)
    const newEndorsements = keepNewEndorsements(
      endorsements,
      state.knownEndorsements
    );

    if (newEndorsements.length === 0) {
      sourceFileLogger.info(`No new endorsements found`);
      continue;
    }

    // add endorsement
    await appendFile(
      ENDORSEMENTS_PATH,
      newEndorsements
        .map((endorsement) =>
          [
            ++seq,
            ...ENDORSEMENTS_COLUMNS.slice(1).map(
              (column) => endorsement[column]
            ),
          ].join(",")
        )
        .join("\n") + "\n"
    );

    sourceFileLogger.info(
      `${endorsements.length} endorsements (${newEndorsements.length} new) found`
    );
  }

  // commit when any CSV changed, not only when there are new credits
  const sourceFilesChanged =
    (await readFile(SOURCE_FILES_PATH, "utf8")) !== initialSourceFilesData;
  const removedFilesChanged =
    (await readFile(REMOVED_FILES_PATH, "utf8")) !== initialRemovedFilesData;
  const hasNewCredits = seq >= startSeq;

  if (!hasNewCredits && !sourceFilesChanged && !removedFilesChanged) {
    mainLogger.info("No new changes");
    return;
  }

  // set outputs
  await appendFile(String(process.env.GITHUB_OUTPUT), `hasUpdate=1${EOL}`);
  if (hasNewCredits) {
    // notify.js only runs when there are new credits to send
    await appendFile(String(process.env.GITHUB_OUTPUT), `hasNewCredits=1${EOL}`);
    await appendFile(
      String(process.env.GITHUB_OUTPUT),
      `startSeq=${startSeq}${EOL}`
    );
    await appendFile(String(process.env.GITHUB_OUTPUT), `endSeq=${seq}${EOL}`);
  }

  mainLogger.info({ startSeq, endSeq: seq }, "done");
}
