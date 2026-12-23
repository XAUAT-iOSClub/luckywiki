import test from "node:test";
import assert from "node:assert/strict";
import { toSearchResult } from "@/lib/search";
import { buildLexicalQuery, buildLexicalTerms } from "@/lib/search-query";

const row = {
  id: "a1",
  path: "life/card",
  title: "指南",
  description: null,
  tags: ["校园"],
  markdown: `${"前言。".repeat(80)}校园卡丢失后请前往一卡通中心补办。${"结尾。".repeat(80)}`,
  score: 1,
  updatedAt: new Date(0),
};

test("search results never contain the article body", () => {
  const result = toSearchResult(
    { ...row, totalCount: 3 } as typeof row,
    "校园卡",
    ["校园卡"],
  );

  assert.deepEqual(Object.keys(result).sort(), [
    "description", "excerpt", "id", "matchField", "path", "score", "tags",
    "title", "updatedAt",
  ]);
});

test("excerpts are centered on a key term when the question is not quoted verbatim", () => {
  const query = "校园卡怎么补办？";
  const result = toSearchResult(row, query, buildLexicalTerms(query));

  assert.match(result.excerpt ?? "", /校园卡丢失/);
  assert.equal(result.matchField, "content");
  assert.ok((result.excerpt ?? "").length < 400);
});

test("lexical queries never contain characters or words the BM25 parser rejects", () => {
  assert.doesNotMatch(buildLexicalQuery("c++ (foo) title:bar"), /[+():]/);
  assert.equal(buildLexicalQuery("cats AND dogs"), "cats OR dogs");
  assert.deepEqual(buildLexicalTerms("NOT OR IN"), []);
});
