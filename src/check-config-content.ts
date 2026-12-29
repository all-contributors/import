/** Why a config file's content isn't usable. */
export type ContentProblem =
  | 'unreadable'
  | 'invalid-json'
  | 'no-project-name'
  | 'empty-contributors';

/**
 * Say why a config file's content isn't a usable all-contributors config, if it isn't.
 *
 * Copies are found by blob SHA, but a matching SHA only means one repo copied
 * another when the file is a real config. Many unrelated repos start from the
 * same blank template, and a broken file can't be read for credits at all.
 *
 * @param text - The file content, or null/undefined if it couldn't be read.
 * @returns Why it isn't a real config, or null if it is one.
 * @example
 * checkConfigContent('{"projectName":"site","contributors":[{"login":"jane"}]}'); // null
 * checkConfigContent('{"projectName":"","contributors":[]}'); // "no-project-name"
 */
export function checkConfigContent(text: string | null | undefined): ContentProblem | null {
  if (typeof text !== 'string') return 'unreadable';
  let config: unknown;
  try {
    config = JSON.parse(text);
  } catch {
    return 'invalid-json';
  }
  if (!config || typeof config !== 'object' || Array.isArray(config)) return 'invalid-json';
  const { contributors, projectName } = config as Record<string, unknown>;
  if (typeof projectName !== 'string' || projectName.trim() === '') return 'no-project-name';
  if (!Array.isArray(contributors) || contributors.length === 0) return 'empty-contributors';
  return null;
}
