// @ts-check

/**
 * @type {import("..").SourceFilesColumnKeys}
 */
export const SOURCE_FILES_COLUMNS = [
  "owner_id",
  "owner_login",
  "repo_id",
  "repo_name",
  "path",
  "last_commit_sha",
  "last_updated_at",
  "last_file_sha",
  "created_at",
];
export const SOURCE_FILES_PATH = "data/source-files.csv";

/**
 * Source files taken out of source-files.csv, and why.
 *
 * - `removed_at`: when the file was taken out.
 * - `removed_reason`: `deleted` (the repo is gone), `blocked` (GitHub blocked
 *   the repo), `file-removed` (the repo exists but the file doesn't), or
 *   `duplicate` (a copy of another file).
 * - `duplicate_of`: for duplicates, the original's `repo_id/path` (see
 *   `duplicateOfValue` in find-duplicate-of.js). Empty otherwise.
 */
export const REMOVED_FILES_COLUMNS = [
  ...SOURCE_FILES_COLUMNS,
  "removed_at",
  "removed_reason",
  "duplicate_of",
];
export const REMOVED_FILES_PATH = "data/removed-files.csv";

/**
 * @type {import("..").DatabaseColumnKeys}
 */
export const ENDORSEMENTS_COLUMNS = [
  "seq",
  "owner_id",
  "owner_login",
  "repo_id",
  "repo_name",
  "creator_user_id",
  "creator_user_login",
  "recipient_user_id",
  "recipient_user_login",
  "type",
  "created_at",
  "source_context_url",
];

export const ENDORSEMENTS_PATH = "data/endorsements.csv";
