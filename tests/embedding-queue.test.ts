import test from "node:test";
import assert from "node:assert/strict";
import { enqueueArticleEmbeddingSync } from "@/lib/embedding-queue";

const message = { articleId: "a1", updatedAt: new Date("2026-01-02T03:04:05.678Z") };
type Deliver = NonNullable<Parameters<typeof enqueueArticleEmbeddingSync>[1]>;

test("a queue outage is reported, not thrown", async (t) => {
  t.mock.method(console, "error", () => undefined);
  process.env.VERCEL = "1";
  t.after(() => delete process.env.VERCEL);

  const failing = (async () => {
    throw new Error("queue down");
  }) as unknown as Deliver;

  assert.equal(await enqueueArticleEmbeddingSync(message, failing), false);
});

test("messages carry the exact row timestamp the consumer compares with", async (t) => {
  process.env.VERCEL = "1";
  t.after(() => delete process.env.VERCEL);
  let payload: unknown;
  const deliver = (async (_topic: string, body: unknown) => {
    payload = body;
  }) as unknown as Deliver;

  assert.equal(await enqueueArticleEmbeddingSync(message, deliver), true);
  assert.deepEqual(payload, { articleId: "a1", updatedAt: "2026-01-02T03:04:05.678Z" });
});
