/**
 * Takes an endorsement object and turns it into a unique key
 * that can be used to avoid duplicates efficiently.
 *
 * Uses `repo_id`, not the owner, because a repo keeps its ID when it is
 * renamed or moved to another owner. Includes `type` because each row is
 * one contribution type for one person.
 *
 * dec 7 2026: removed creator_user_id because if another user endorses the
 * same person for the same contribution type, it should be considered a
 * duplicate.
 *
 * @param {{repo_id: number, recipient_user_id: number, type: string}} endorsement
 * @returns {string}
 */
export function endorsementToUniqueKey(endorsement) {
  return [
    endorsement.repo_id,
    endorsement.recipient_user_id,
    endorsement.type,
  ].join("-");
}
