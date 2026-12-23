import { send } from "@vercel/queue";

export const EMBEDDING_QUEUE_TOPIC = "article-embedding-sync";

export type EmbeddingSyncMessage = {
  articleId: string;
  updatedAt: string;
};

/**
 * Schedules a re-index of one article. Never throws: callers run this after
 * their database write has committed, so a queue outage must not skip cache
 * invalidation or report a saved article as failed. A dropped message only
 * leaves the search index stale until the next save or `pnpm agent:index`.
 *
 * `updatedAt` has to be the value stored on the article row. The consumer
 * discards messages whose timestamp does not match it exactly.
 */
export async function enqueueArticleEmbeddingSync(
  message: { articleId: string; updatedAt: Date },
  deliver: typeof send = send,
): Promise<boolean> {
  // 非 Vercel 环境（本地开发/自托管）拿不到 Queue 的 OIDC 凭证，入队必然失败，直接跳过。
  if (!process.env.VERCEL) {
    return false;
  }

  const payload: EmbeddingSyncMessage = {
    articleId: message.articleId,
    updatedAt: message.updatedAt.toISOString(),
  };

  try {
    await deliver(EMBEDDING_QUEUE_TOPIC, payload, {
      idempotencyKey: `${payload.articleId}:${payload.updatedAt}`,
      retentionSeconds: 86_400,
    });
    return true;
  } catch (error) {
    console.error("[embedding-queue] failed to enqueue article sync", {
      articleId: payload.articleId,
      error,
    });
    return false;
  }
}
