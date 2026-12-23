/**
 * Whether an editor was opened on an older version than the one now stored.
 * `baseUpdatedAt` is the article's `updatedAt` at the time the editor loaded
 * it. A missing or malformed value counts as stale: it can only come from a
 * page that predates this check, and those are exactly the ones to stop.
 */
export function isStaleArticleEdit(baseUpdatedAt: unknown, currentUpdatedAt: Date) {
  if (typeof baseUpdatedAt !== "string" || !baseUpdatedAt) {
    return true;
  }

  return new Date(baseUpdatedAt).getTime() !== currentUpdatedAt.getTime();
}
