import test, { after, before } from "node:test";
import assert from "node:assert/strict";
import { PrismaPg } from "@prisma/adapter-pg";
import { hashPassword } from "better-auth/crypto";
import { PrismaClient } from "@/generated/prisma/client";
import { generateApiKey } from "@/lib/mcp/api-keys";

// Runs against a started server and writes to its database. Both must be named
// explicitly and be local, so an ambient DATABASE_URL can never be used.
const baseUrl = process.env.E2E_BASE_URL ?? "";
const databaseUrl = process.env.E2E_DATABASE_URL ?? "";
const enabled = Boolean(baseUrl && databaseUrl);
const options = { skip: !enabled };

const run = `e2e-${Date.now().toString(36)}`;
const password = `pw-${run}-long-enough`;
let db: PrismaClient;
let apiKey = "";

before(async () => {
  if (!enabled) return;

  for (const url of [baseUrl, databaseUrl]) {
    assert.match(new URL(url).hostname, /^(localhost|127\.0\.0\.1)$/);
  }

  db = new PrismaClient({ adapter: new PrismaPg({ connectionString: databaseUrl }) });
  const hashed = await hashPassword(password);

  for (const role of ["ROOT", "AUTHOR", "USER"] as const) {
    const id = `${run}-${role}`;
    await db.user.create({
      data: {
        id,
        name: id,
        email: `${id}@example.com`.toLowerCase(),
        emailVerified: true,
        role,
        accounts: { create: { accountId: id, providerId: "credential", password: hashed } },
      },
    });
  }

  const key = generateApiKey();
  apiKey = key.key;
  await db.mcpApiKey.create({
    data: {
      name: run,
      keyHash: key.hash,
      prefix: key.prefix,
      userId: `${run}-AUTHOR`,
      rateLimit: null,
    },
  });
});

after(async () => {
  if (!enabled) return;
  await db.article.deleteMany({ where: { authorId: { startsWith: run } } });
  await db.log.deleteMany({ where: { userId: { startsWith: run } } });
  await db.user.deleteMany({ where: { id: { startsWith: run } } });
  await db.$disconnect();
});

function api(path: string, init: { method?: string; body?: unknown; headers?: HeadersInit } = {}) {
  return fetch(`${baseUrl}${path}`, {
    method: init.method ?? "GET",
    redirect: "manual",
    headers: {
      authorization: `Bearer ${apiKey}`,
      "content-type": "application/json",
      ...init.headers,
    },
    body: init.body === undefined ? undefined : JSON.stringify(init.body),
  });
}

async function createArticle(body: Record<string, unknown>) {
  const response = await api("/api/v1/articles", {
    method: "POST",
    body: { title: run, markdown: "text", status: "PUBLISHED", ...body },
  });
  assert.equal(response.status, 201, await response.clone().text());
  return (await response.json()).data as { id: string; path: string };
}

async function signIn(role: "ROOT" | "AUTHOR" | "USER") {
  const response = await fetch(`${baseUrl}/api/auth/sign-in/email`, {
    method: "POST",
    headers: { "content-type": "application/json", origin: baseUrl },
    body: JSON.stringify({ email: `${run}-${role}@example.com`.toLowerCase(), password }),
  });
  assert.equal(response.status, 200, await response.text());
  return response.headers.getSetCookie().map((cookie) => cookie.split(";")[0]).join("; ");
}

const page = (path: string) =>
  fetch(`${baseUrl}/zh/wiki/${path.split("/").map(encodeURIComponent).join("/")}`, {
    redirect: "manual",
  });

test("REST paths are canonicalized so the created page can be opened", options, async () => {
  const article = await createArticle({ path: `/${run}/Guide/Intro/` });

  assert.equal(article.path, `${run}/guide/intro`);
  const response = await page(article.path);
  assert.equal(response.status, 200);
  assert.match(await response.text(), new RegExp(`<h1[^>]*>${run}</h1>`));

  for (const path of ["tag/x", "category", "a/../b", "/"]) {
    const rejected = await api("/api/v1/articles", {
      method: "POST",
      body: { title: "x", markdown: "x", path },
    });
    assert.equal(rejected.status, 400, path);
  }
});

test("updates and archiving are visible on the next request", options, async () => {
  const path = `${run}/校园/一卡通`;
  await createArticle({ path, markdown: "第一版内容" });
  assert.match(await (await page(path)).text(), /第一版内容/);

  const apiPath = `/api/v1/articles/${path.split("/").map(encodeURIComponent).join("/")}`;
  assert.equal((await api(apiPath)).status, 200);
  const updated = await api(apiPath, { method: "PUT", body: { markdown: "第二版内容" } });
  assert.equal(updated.status, 200, await updated.clone().text());

  const html = await (await page(path)).text();
  assert.match(html, /第二版内容/);
  assert.doesNotMatch(html, /第一版内容/);

  assert.equal((await api(apiPath, { method: "DELETE" })).status, 200);
  assert.equal((await api(apiPath)).status, 410);
});

test("an article stored under a legacy mixed-case path can still be repaired", options, async () => {
  const legacy = `${run}/Legacy/Page`;
  await db.article.create({
    data: {
      path: legacy, title: run, markdown: "legacy", status: "PUBLISHED",
      authorId: `${run}-AUTHOR`,
    },
  });
  const response = await api(`/api/v1/articles/${legacy}`, {
    method: "PUT",
    body: { path: legacy.toLowerCase() },
  });

  assert.equal(response.status, 200, await response.clone().text());
  assert.equal((await page(legacy.toLowerCase())).status, 200);
});

test("search answers questions, never exposes the body, and survives syntax", options, async () => {
  const word = `Zyx${run.replace(/[^a-z0-9]/g, "")}`;
  await createArticle({
    path: `${run}/search`,
    title: "图书馆借阅证挂失办理",
    markdown: `${word} 借阅证遗失后请到服务台挂失。`,
    tags: [`${run}-tag`],
  });
  const search = async (query: string) => {
    const response = await fetch(`${baseUrl}/api/search?q=${encodeURIComponent(query)}`, {
      headers: { "x-forwarded-for": "10.1.0.1" },
    });
    assert.equal(response.status, 200, `${query}: ${await response.clone().text()}`);
    return (await response.json()).data as {
      totalCount: number;
      results: Array<Record<string, unknown>>;
    };
  };
  const finds = async (query: string) =>
    (await search(query)).results.some((result) => result.path === `${run}/search`);

  assert.ok(await finds("借阅证怎么挂失？"), "natural-language question");
  assert.ok(await finds(word), "exact word");
  assert.ok(await finds(word.slice(0, -2)), "partial word");
  assert.ok(await finds(`${run}-tag`), "tag");

  const { results } = await search(word);
  assert.equal("markdown" in results[0]!, false);
  assert.match(String(results[0]!.excerpt), /借阅证遗失/);

  for (const query of ["c++ (foo", "title:", "a AND", "100%", "\\", "'"]) {
    await search(query);
  }
});

test("author HTML cannot run script on the wiki origin", options, async () => {
  const article = await createArticle({
    path: `${run}/xss`,
    title: "</script><script>window.pwned=1</script>",
    editor: "html",
    markdown:
      '<h2 id="ok" class="keep">ok</h2><script>window.pwned=2</script><img src="x" onerror="window.pwned=3"><a href="javascript:pwned()">x</a>',
  });
  const response = await page(article.path);
  const html = await response.text();

  assert.match(html, /<h2 id="ok" class="keep">ok<\/h2>/);
  assert.doesNotMatch(html, /<script>window\.pwned/);
  assert.doesNotMatch(html, /<img[^>]+onerror/);
  assert.doesNotMatch(html, /href="javascript:/);
  const csp = response.headers.get("content-security-policy") ?? "";
  assert.match(csp, /object-src 'none'/);
  assert.match(csp, /base-uri 'self'/);
  assert.doesNotMatch(csp, /unsafe-eval/);
});

test("MCP keys follow the admin roles and limits", options, async () => {
  const create = async (cookie: string, body: unknown) =>
    (
      await fetch(`${baseUrl}/api/admin/mcp-keys`, {
        method: "POST",
        headers: { cookie, "content-type": "application/json" },
        body: JSON.stringify(body),
      })
    ).status;
  const [root, author, user] = await Promise.all([
    signIn("ROOT"), signIn("AUTHOR"), signIn("USER"),
  ]);

  assert.equal(await create("", { name: "k" }), 401);
  assert.equal(await create(user, { name: "k" }), 403);
  assert.equal(await create(author, { name: "k", rateLimit: 0 }), 400);
  assert.equal(await create(author, { name: "k", rateLimit: null }), 403);
  assert.equal(await create(root, { name: "k", rateLimit: null }), 201);

  // One key exists already; the tenth is the last one allowed.
  const statuses: number[] = [];
  for (let index = 0; index < 10; index += 1) {
    statuses.push(await create(author, { name: `k${index}`, rateLimit: 5 }));
  }
  assert.deepEqual(statuses, [...Array(9).fill(201), 409]);
});

test("log cleanup needs the cron secret and keeps recent rows", options, async (t) => {
  const secret = process.env.E2E_CRON_SECRET;
  if (!secret) return t.skip("E2E_CRON_SECRET is not set");

  const key = await db.mcpApiKey.findFirstOrThrow({ where: { name: run } });
  const row = (createdAt: Date) => ({
    apiKeyId: key.id, userId: key.userId, method: run, status: "success", durationMs: 1,
    createdAt,
  });
  await db.mcpCallLog.createMany({
    data: [row(new Date(Date.now() - 200 * 86_400_000)), row(new Date())],
  });

  assert.equal((await fetch(`${baseUrl}/api/cron/log-cleanup`)).status, 401);
  assert.equal(await db.mcpCallLog.count({ where: { method: run } }), 2);
  const response = await fetch(`${baseUrl}/api/cron/log-cleanup`, {
    headers: { authorization: `Bearer ${secret}` },
  });
  assert.equal(response.status, 200);
  assert.equal(await db.mcpCallLog.count({ where: { method: run } }), 1);
});

test("rate limits count each caller separately", options, async (t) => {
  if (!process.env.E2E_AGENT_LIMIT) return t.skip("E2E_AGENT_LIMIT is not set");

  const limit = Number(process.env.E2E_AGENT_LIMIT);
  const caller = `10.2.${Math.floor(Math.random() * 250)}.${Math.floor(Math.random() * 250)}`;
  const ask = async (ip: string) => {
    const response = await fetch(`${baseUrl}/api/agent`, {
      method: "POST",
      headers: { "content-type": "application/json", "x-forwarded-for": ip },
      body: JSON.stringify({ locale: "zh", messages: [{ role: "user", content: "你好" }] }),
    });
    await response.body?.cancel();
    return response.status;
  };
  for (let index = 0; index < limit; index += 1) {
    assert.equal(await ask(caller), 200);
  }
  assert.equal(await ask(caller), 429);
  assert.equal(await ask(`${caller}9`.replace(/^10\.2/, "10.3")), 200);

  // 60 anonymous requests per hour and address on the public read API.
  const taxonomy = async (ip: string) => {
    const response = await fetch(`${baseUrl}/api/v1/taxonomy`, {
      headers: { "x-forwarded-for": ip },
    });
    await response.arrayBuffer();
    return response.status;
  };
  const statuses = await Promise.all(Array.from({ length: 61 }, () => taxonomy(caller)));
  assert.equal(statuses.filter((status) => status === 429).length, 1);
  assert.equal(await taxonomy(caller.replace(/^10\.2/, "10.4")), 200);
});
