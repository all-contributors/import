import type { SourceFile } from './source-file.ts';

/**
 * Takes a source file object and turns it into a unique key
 *
 * Uses `repoId`, not the owner and repo names, because a repo keeps its ID
 * when it is renamed or moved to another owner. With names, a moved repo
 * looked like a new file and its whole history was read again.
 *
 * @param file - The file. Only its repo ID and path are used.
 * @returns The key, as "repoId-path".
 */
export function sourceFilesToUniqueKey(file: Pick<SourceFile, 'path' | 'repoId'>): string {
  return [file.repoId, file.path].join('-');
}
