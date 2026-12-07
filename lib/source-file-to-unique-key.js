/**
 * Takes a source file object and turns it into a unique key
 *
 * Uses `repoId`, not the owner and repo names, because a repo keeps its ID
 * when it is renamed or moved to another owner. With names, a moved repo
 * looked like a new file and its whole history was read again.
 *
 * @param {import('..').SourceFile} sourceFile
 * @returns {string}
 */
export function sourceFilesToUniqueKey(sourceFile) {
  return [sourceFile.repoId, sourceFile.path].join("-");
}
