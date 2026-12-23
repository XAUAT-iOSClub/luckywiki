import test from "node:test";
import assert from "node:assert/strict";
import { validateNewArticlePath } from "@/lib/articles/path-rules";
import { isStaleArticleEdit } from "@/lib/articles/edit-conflict";
import {
  isSameArticleDraft,
  readArticleDraft,
  writeArticleDraft,
  type ArticleDraft,
} from "@/lib/articles/draft-storage";
import { ArticleStatus } from "@/generated/prisma/enums";
import { buildSectionSummaries, buildTagSummaries } from "@/lib/admin";

test("new article paths are canonicalized and unreachable ones rejected", () => {
  assert.deepEqual(validateNewArticlePath("/Guide//Intro/"), {
    status: "ok",
    path: "guide/intro",
  });
  assert.equal(validateNewArticlePath("tag/foo").status, "reserved");
  assert.equal(validateNewArticlePath("Category").status, "reserved");
  assert.equal(validateNewArticlePath(" / ").status, "empty");
  assert.equal(validateNewArticlePath("a/../b").status, "invalid");
  assert.equal(validateNewArticlePath("").status, "empty");
  assert.equal(validateNewArticlePath("a/ b").status, "invalid");
});

test("an edit is stale unless it started from the stored version", () => {
  const stored = new Date("2026-01-01T00:00:00.123Z");

  assert.equal(isStaleArticleEdit(stored.toISOString(), stored), false);
  assert.equal(isStaleArticleEdit("2026-01-01T00:00:00.122Z", stored), true);
  assert.equal(isStaleArticleEdit("", stored), true);
  assert.equal(isStaleArticleEdit(null, stored), true);
  assert.equal(isStaleArticleEdit("garbage", stored), true);
});

const draft: ArticleDraft = {
  title: "t", path: "p", description: "", tags: "a, b", editor: "markdown",
  markdown: "# x", status: "DRAFT", baseUpdatedAt: "", savedAt: 1,
};

test("local drafts round-trip and never throw", () => {
  const data = new Map<string, string>();
  const storage = {
    getItem: (key: string) => data.get(key) ?? null,
    setItem: (key: string, value: string) => void data.set(key, value),
    removeItem: (key: string) => void data.delete(key),
  };
  writeArticleDraft(storage, "k", draft);
  assert.deepEqual(readArticleDraft(storage, "k"), draft);
  assert.equal(isSameArticleDraft(draft, { ...draft, savedAt: 2 } as ArticleDraft), true);
  assert.equal(isSameArticleDraft(draft, { ...draft, markdown: "y" }), false);
  assert.equal(
    isSameArticleDraft({ ...draft, markdown: "a\nb" }, { ...draft, markdown: "a\r\nb" }),
    true,
  );

  data.set("k", "{not json");
  assert.equal(readArticleDraft(storage, "k"), null);
  data.set("k", JSON.stringify({ title: "old release" }));
  assert.equal(readArticleDraft(storage, "k"), null);

  const broken = { ...storage, setItem: () => { throw new Error("quota"); } };
  assert.doesNotThrow(() => writeArticleDraft(broken, "k", draft));
});

test("archived articles are not counted as drafts", () => {
  const article = (status: ArticleStatus) => ({
    id: status, path: `guide/${status}`, title: status, status, tags: ["x"],
    updatedAt: new Date(0), author: { name: "a" }, _count: { comments: 0 },
  });
  const articles = [
    article(ArticleStatus.PUBLISHED),
    article(ArticleStatus.DRAFT),
    article(ArticleStatus.ARCHIVED),
  ];

  for (const [summary] of [buildSectionSummaries(articles), buildTagSummaries(articles)]) {
    assert.equal(summary?.totalArticles, 3);
    assert.equal(summary?.publishedArticles, 1);
    assert.equal(summary?.draftArticles, 1);
  }
});
