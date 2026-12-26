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
} from "./lib/constants.js";
import { endorsementToUniqueKey } from "./lib/endorsement-to-unique-key.js";
import { keepNewEndorsements } from "./lib/keep-new-endorsements.js";
import { sourceFilesToUniqueKey } from "./lib/source-file-to-unique-key.js";
import { MAX_RETRY_COUNT } from "./lib/octokit.js";
import { searchSourceFiles } from "./lib/search-source-files.js";
import { getRemovedReason } from "./lib/get-removed-reason.js";
import { removedFileKeys } from "./lib/removed-file-keys.js";
import { createDuplicateFinder } from "./lib/find-duplicate-of.js";
import {
  getFileDates,
  BATCH_SIZE as DATES_BATCH_SIZE,
} from "./lib/get-file-dates.js";

/**
 * Recheck known .all-contributorsrc files and search for new ones.
 *
 * @param {InstanceType<typeof import('./lib/octokit.js').default>} app - The import GitHub App.
 * @param {import("pino").Logger} [logger] - Where to log progress.
 * @param {object} [options] - Run options.
 * @param {boolean} [options.searchOnly] - Only search for new files and add them with their SHA and dates, without credits.
 * @param {boolean} [options.creditsOnly] - Only recheck known files for new credits; skip the search.
 * @returns {Promise<void>}
 */
export default async function run(
  app,
  logger = pino(),
  { searchOnly = false, creditsOnly = false } = {}
) {
  const mainLogger = logger.child({ name: "main" });

  const octokit = await app.getInstallationOctokit(39496318);

  const {
    data: {
      resources: { core, search },
    },
  } = await octokit.request("GET /rate_limit");
  mainLogger.info(
    {
      searchRateRemaining: search.remaining,
      rateLimitRemaining: core.remaining,
    },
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
  // (skipped in search-only mode)
  if (searchOnly) mainLogger.info("Search-only mode: skipping known source files");
  for (const sourceFile of searchOnly ? [] : Object.values(knownSourceFiles)) {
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

  // search for ".all-contributorsrc" files, split by size past the 1,000-result cap
  // (skipped in credits-only mode)
  if (creditsOnly) mainLogger.info("Credits-only mode: skipping search");
  // https://docs.github.com/rest/search#search-code
  let numSearchResults = 0;
  // files moved to removed-files.csv (deleted repos, copies) stay out of source-files.csv
  const removedKeys = removedFileKeys(initialRemovedFilesData);
  let numSkippedRemoved = 0;
  let numSkippedKnown = 0;
  // a new file with the same content as a known file is a copy
  const duplicates = createDuplicateFinder(
    octokit,
    mainLogger,
    Object.values(state.knownSourceFiles)
  );
  let numDuplicates = 0;
  /** @type {import(".").SourceFile[]} new files waiting for their dates (search-only mode) */
  const newSourceFiles = [];
  const searchResults = creditsOnly
    ? []
    : searchSourceFiles(octokit, mainLogger);
  for await (const searchResult of searchResults) {
    numSearchResults += 1;
    if (numSearchResults % 100 === 0) {
      mainLogger.info({ numSearchResults }, "Handling search results");
    }

    const sourceFileLogger = mainLogger.child({
      owner: searchResult.repository.owner.login,
      repo: searchResult.repository.name,
      path: searchResult.path,
    });
    /** @type {import(".").SourceFile} */
    const sourceFile = {
      owner: searchResult.repository.owner.login,
      ownerId: searchResult.repository.owner.id,
      repo: searchResult.repository.name,
      repoId: searchResult.repository.id,
      path: searchResult.path,
    };

    const key = sourceFilesToUniqueKey(sourceFile);

    // counted, not logged one by one: most search results are known files
    if (state.knownSourceFiles[key]) {
      numSkippedKnown += 1;
      continue;
    }

    if (removedKeys.has(key)) {
      numSkippedRemoved += 1;
      continue;
    }

    // a copy goes straight to removed-files.csv, so it never gets credits
    const duplicateOf = await duplicates.findDuplicateOf(
      sourceFile,
      searchResult.sha
    );
    if (duplicateOf) {
      // never loaded, so last_commit_sha and the dates stay empty
      const columns = sourceFileColumns({
        ...sourceFile,
        lastFileSha: searchResult.sha,
      });
      const removedAt = new Date().toISOString();
      await appendFile(
        REMOVED_FILES_PATH,
        [...columns, removedAt, "duplicate", duplicateOf].join(",") + "\n"
      );
      removedKeys.add(key);
      numDuplicates += 1;
      sourceFileLogger.info(
        `Copy of ${duplicateOf}, added to ${REMOVED_FILES_PATH}`
      );
      continue;
    }

    if (searchOnly) {
      // hold new files until there are enough to look up their dates together
      sourceFile.lastFileSha = searchResult.sha;
      // later copies of this file in the same run point to it
      duplicates.add(sourceFile, searchResult.sha);
      newSourceFiles.push(sourceFile);
      state.knownSourceFiles[key] = sourceFile;
      sourceFileLogger.info(`New source file found`);
      if (newSourceFiles.length >= DATES_BATCH_SIZE) {
        await addNewSourceFiles(octokit, newSourceFiles.splice(0));
      }
      continue;
    }

    const result = await findRepositoryFileEndorsements(
      octokit,
      mainLogger,
      state,
      sourceFile
    );

    if (!result) continue;

    const {
      endorsements,
      lastCommitSha,
      lastUpdatedAt,
      lastFileSha,
      createdAt,
    } = result;

    await appendFile(
      SOURCE_FILES_PATH,
      [
        searchResult.repository.owner.id,
        searchResult.repository.owner.login,
        searchResult.repository.id,
        searchResult.repository.name,
        searchResult.path,
        lastCommitSha,
        lastUpdatedAt,
        lastFileSha,
        createdAt ?? "",
      ].join(",") + "\n"
    );
    // later copies of this file in the same run point to it
    duplicates.add(sourceFile, lastFileSha);

    const uniqueEndorsements = keepNewEndorsements(
      endorsements,
      state.knownEndorsements
    ).map((endorsement) =>
      [
        ++seq,
        ...ENDORSEMENTS_COLUMNS.slice(1).map((column) => endorsement[column]),
      ].join(",")
    );

    if (uniqueEndorsements.length > 0) {
      await appendFile(
        ENDORSEMENTS_PATH,
        uniqueEndorsements.join("\n") + "\n"
      );
    }

    sourceFileLogger.info(
      `${endorsements.length} endorsements (${uniqueEndorsements.length} new) found`
    );
  }

  if (!creditsOnly) {
    mainLogger.info(
      { numSkippedKnown },
      `Skipped ${numSkippedKnown} search results already in ${SOURCE_FILES_PATH}`
    );
    mainLogger.info(
      { numSkippedRemoved },
      `Skipped ${numSkippedRemoved} search results listed in ${REMOVED_FILES_PATH}`
    );
    mainLogger.info(
      { numDuplicates },
      `Added ${numDuplicates} copies of known files to ${REMOVED_FILES_PATH}`
    );
  }

  // add the last new files that didn't fill a whole batch
  await addNewSourceFiles(octokit, newSourceFiles.splice(0));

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

/**
 * Look up the dates of new source files and add them to source-files.csv.
 *
 * Used by the Find workflow (search-only mode). It fills in last_updated_at,
 * last_file_sha and created_at, but leaves last_commit_sha empty: that tells
 * the credits run the file's history was never loaded.
 *
 * @param {any} octokit - An authenticated client.
 * @param {import(".").SourceFile[]} sourceFiles - New files, each with lastFileSha set.
 * @returns {Promise<void>}
 */
async function addNewSourceFiles(octokit, sourceFiles) {
  if (sourceFiles.length === 0) return;

  const dates = await getFileDates(octokit, sourceFiles);

  const lines = sourceFiles.map((sourceFile) => {
    const fileDates = dates.get(sourceFile);
    // last_commit_sha stays empty: the credits run fills it in
    return sourceFileColumns({
      ...sourceFile,
      lastCommitSha: "",
      lastUpdatedAt: fileDates?.lastUpdatedAt,
      createdAt: fileDates?.createdAt,
    }).join(",");
  });

  await appendFile(SOURCE_FILES_PATH, lines.join("\n") + "\n");
}

/**
 * Make a file's source-files.csv columns, in SOURCE_FILES_COLUMNS order.
 *
 * Fields that aren't set become empty columns.
 *
 * @param {import(".").SourceFile} sourceFile - The file.
 * @returns {string[]} The 9 column values.
 */
function sourceFileColumns(sourceFile) {
  return [
    sourceFile.ownerId,
    sourceFile.owner,
    sourceFile.repoId,
    sourceFile.repo,
    sourceFile.path,
    sourceFile.lastCommitSha,
    sourceFile.lastUpdatedAt,
    sourceFile.lastFileSha, // the file's Git blob hash
    sourceFile.createdAt,
  ].map((value) => (value === undefined || value === null ? "" : String(value)));
}
