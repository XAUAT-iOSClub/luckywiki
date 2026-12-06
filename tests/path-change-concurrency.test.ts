import test from "node:test";
import assert from "node:assert/strict";

// Explicit opt-in: never use an ambient DATABASE_URL for this destructive fixture test.
const testUrl = process.env.PR10_TEST_DATABASE_URL;
test("path rewrite preserves concurrent saves and rolls the entire move back", { skip: !testUrl }, async (t) => {
  const url = new URL(testUrl!);
  assert.equal(url.hostname, "127.0.0.1");
  assert.equal(url.port, "55410");
  assert.equal(url.pathname, "/luckywiki_pr10");
  process.env.DATABASE_URL = testUrl;
  const { PrismaClient } = await import("@/generated/prisma/client");
  const { PrismaPg } = await import("@prisma/adapter-pg");
  const db = new PrismaClient({ adapter: new PrismaPg({ connectionString: testUrl! }) });
  let race: (() => Promise<void>) | undefined;
  const instrumented = db.$extends({
    query: {
      article: {
        async findMany({ args, query }) {
          const rows = await query(args);
          if (args.select?.markdown && args.select?.updatedAt && race) {
            const save = race;
            race = undefined;
            // The separate connection commits AFTER the rewrite reads its snapshot.
            await save();
          }
          // Keep the conflicting reference last so an earlier rewrite has to roll back.
          return args.select?.markdown && args.select?.updatedAt
            ? [...rows].sort((a, b) => String(a.id).localeCompare(String(b.id)))
            : rows;
        },
      },
    },
  });
  (globalThis as unknown as { prisma: unknown }).prisma = instrumented;
  const { applyPathChange } = await import("@/lib/articles/path-change");
  const prefix = `qa-concurrency-${Date.now()}`;
  const actor = await db.user.create({ data: { id: prefix, name: prefix, email: `${prefix}@example.invalid`, role: "ROOT" } });
  try {
    for (const scenario of ["markdown", "metadata", "deleted"] as const) {
      await t.test(scenario, async () => {
        const oldPath = `${prefix}/${scenario}/old`;
        const nextPath = `${prefix}/${scenario}/new`;
        const source = await db.article.create({ data: { path: oldPath, title: "Source", markdown: "Source", authorId: actor.id, status: "PUBLISHED" } });
        const original = `[source](/zh/wiki/${oldPath})`;
        const earlier = await db.article.create({ data: { id: `${prefix}-${scenario}-a`, path: `${prefix}/${scenario}/earlier`, title: "Earlier reference", markdown: original, authorId: actor.id } });
        const ref = await db.article.create({ data: { id: `${prefix}-${scenario}-z`, path: `${prefix}/${scenario}/ref`, title: "Reference", markdown: original, authorId: actor.id } });
        const edited = `${original}\n\nConcurrent user's new paragraph`;
        race = async () => {
          if (scenario === "deleted") await db.article.delete({ where: { id: ref.id } });
          else await db.article.update({ where: { id: ref.id }, data: scenario === "markdown" ? { markdown: edited } : { title: "Concurrent title", updatedAt: new Date(ref.updatedAt.getTime() + 1000) } });
        };
        const args = { target: { kind: "article" as const, articleId: source.id }, nextPathInput: nextPath, actorId: actor.id, source: "rest-api" as const };
        const result = await applyPathChange(args);
        assert.equal(result.status, "concurrent-edit");
        assert.equal(result.conflictPath, ref.path);
        assert.equal(result.currentPath, oldPath);
        assert.equal((await db.article.findUniqueOrThrow({ where: { id: earlier.id } })).markdown, original);
        assert.equal(await db.articleRevision.count({ where: { articleId: earlier.id } }), 0);
        assert.equal((await db.article.findUniqueOrThrow({ where: { id: source.id } })).path, oldPath);
        assert.equal(await db.articleRedirect.count({ where: { articleId: source.id } }), 0);
        assert.equal(await db.articleRevision.count({ where: { articleId: ref.id } }), 0);
        assert.equal(await db.log.count({ where: { userId: actor.id } }), 0);
        const saved = await db.article.findUnique({ where: { id: ref.id } });
        if (scenario === "deleted") assert.equal(saved, null);
        else {
          assert.equal(saved!.markdown, scenario === "markdown" ? edited : original);
          assert.equal(saved!.title, scenario === "metadata" ? "Concurrent title" : "Reference");
        }
        // A deliberate retry reads the latest version, preserving the edit while rewriting.
        const retry = await applyPathChange(args);
        assert.equal(retry.status, "ok");
        if (scenario !== "deleted") {
          const rewritten = await db.article.findUniqueOrThrow({ where: { id: ref.id } });
          assert.equal(rewritten.markdown, (scenario === "markdown" ? edited : original).replace(oldPath, nextPath));
          const revision = await db.articleRevision.findFirstOrThrow({ where: { articleId: ref.id } });
          assert.equal(revision.markdown, rewritten.markdown);
        }
        await db.log.deleteMany({ where: { userId: actor.id } });
      });
    }
  } finally {
    await db.article.deleteMany({ where: { authorId: actor.id } });
    await db.log.deleteMany({ where: { userId: actor.id } });
    await db.user.delete({ where: { id: actor.id } });
    await db.$disconnect();
  }
});
