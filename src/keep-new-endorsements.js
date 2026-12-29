// @ts-check

import { endorsementToUniqueKey } from "./endorsement-to-unique-key.js";

/**
 * Returns only the endorsements whose key is not in `knownEndorsements`,
 * and adds their keys to it, so a later file or commit in the same run
 * can't record them again.
 *
 * Why: when a file changed since the last run, the collector compares the
 * first new commit with an empty contributor list, so everyone already in
 * the file looks new. Checking every endorsement against what is already
 * in the data drops those repeats.
 *
 * @template {{repo_id: number, recipient_user_id: number, type: string}} T
 * @param {T[]} endorsements
 * @param {Set<string>} knownEndorsements keys from endorsementToUniqueKey
 * @returns {T[]}
 */
export function keepNewEndorsements(endorsements, knownEndorsements) {
  return endorsements.filter((endorsement) => {
    const key = endorsementToUniqueKey(endorsement);
    if (knownEndorsements.has(key)) return false;

    knownEndorsements.add(key);
    return true;
  });
}
