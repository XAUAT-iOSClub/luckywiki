import { z } from "zod";

const draftSchema = z.object({
  title: z.string(),
  path: z.string(),
  description: z.string(),
  tags: z.string(),
  editor: z.string(),
  markdown: z.string(),
  status: z.enum(["DRAFT", "PUBLISHED", "ARCHIVED"]),
  /** `updatedAt` of the article version this draft was based on. */
  baseUpdatedAt: z.string(),
  savedAt: z.number(),
});

export type ArticleDraft = z.infer<typeof draftSchema>;
export type ArticleDraftValues = Omit<ArticleDraft, "baseUpdatedAt" | "savedAt">;

type DraftStorage = Pick<Storage, "getItem" | "setItem" | "removeItem">;

const draftFields = [
  "title", "path", "description", "tags", "editor", "markdown", "status",
] as const satisfies ReadonlyArray<keyof ArticleDraftValues>;

export function getArticleDraftKey(articleId?: string) {
  return `luckywiki-article-draft:${articleId ?? "new"}`;
}

/**
 * Line endings are ignored: submitting a form turns every newline into CRLF,
 * while the editor may use LF, and that alone is not an unsaved change.
 */
export function isSameArticleDraft(left: ArticleDraftValues, right: ArticleDraftValues) {
  return draftFields.every(
    (field) => normalizeNewlines(left[field]) === normalizeNewlines(right[field]),
  );
}

function normalizeNewlines(value: string) {
  return value.replace(/\r\n/g, "\n");
}

// Storage can be full, disabled or hold data from an older release. A local
// backup must never break the editor, so every failure reads as "no draft".

export function readArticleDraft(storage: DraftStorage, key: string): ArticleDraft | null {
  try {
    const parsed = draftSchema.safeParse(JSON.parse(storage.getItem(key) ?? "null"));
    return parsed.success ? parsed.data : null;
  } catch {
    return null;
  }
}

export function writeArticleDraft(storage: DraftStorage, key: string, draft: ArticleDraft) {
  try {
    storage.setItem(key, JSON.stringify(draft));
  } catch {
    // The server copy is still authoritative.
  }
}

export function removeArticleDraft(storage: DraftStorage, key: string) {
  try {
    storage.removeItem(key);
  } catch {
    // Nothing to clean up when storage is unavailable.
  }
}
