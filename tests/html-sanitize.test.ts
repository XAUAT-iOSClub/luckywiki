import test from "node:test";
import assert from "node:assert/strict";
import { sanitizeArticleHtml } from "@/lib/html-sanitize";

const attacks: Array<[string, string]> = [
  ["script element", `<p>a</p><script>alert(1)</script>`],
  ["event handler", `<img src="https://x.test/a.png" onerror="alert(1)">`],
  ["unquoted handler", `<svg onload=alert(1)><path d="M0 0"/></svg>`],
  ["javascript link", `<a href="javascript:alert(1)">x</a>`],
  ["obfuscated javascript link", `<a href="jav&#x09;ascript:alert(1)">x</a>`],
  ["javascript link in svg", `<svg><a xlink:href="javascript:alert(1)"><text>x</text></a></svg>`],
  ["animated link", `<svg><a><animate attributeName="href" values="javascript:alert(1)"/></a></svg>`],
  ["foreignObject", `<svg><foreignObject><img src=x onerror=alert(1)></foreignObject></svg>`],
  ["svg style breakout", `<svg><style><img src=x onerror=alert(1)></style></svg>`],
  ["math breakout", `<math><mtext><table><mglyph><style><img src=x onerror=alert(1)></style></mglyph></table></mtext></math>`],
  ["noscript breakout", `<noscript><p title="</noscript><img src=x onerror=alert(1)>"></noscript>`],
  ["iframe srcdoc", `<iframe srcdoc="<script>alert(1)</script>"></iframe>`],
  ["iframe javascript", `<iframe src="javascript:alert(1)"></iframe>`],
  ["iframe data", `<iframe src="data:text/html,<script>alert(1)</script>"></iframe>`],
  ["form action", `<form action="javascript:alert(1)"><button formaction="javascript:alert(1)">x</button></form>`],
  ["object and embed", `<object data="javascript:alert(1)"></object><embed src="javascript:alert(1)">`],
  ["base element", `<base href="https://evil.test/"><p>x</p>`],
  ["meta refresh", `<meta http-equiv="refresh" content="0;url=javascript:alert(1)">`],
];

for (const [name, html] of attacks) {
  test(`sanitizer neutralizes: ${name}`, () => {
    const output = sanitizeArticleHtml(html);

    assert.doesNotMatch(output, /<(script|iframe|object|embed|base|meta|form|foreignobject|animate|math|noscript)\b/i);
    assert.doesNotMatch(output, /<[^>]+\son\w+\s*=/i);
    assert.doesNotMatch(output, /=\s*["']?\s*javascript:/i);
    // Sanitizing again must be a no-op, otherwise re-parsing changes meaning.
    assert.equal(sanitizeArticleHtml(output), output);
  });
}

test("sanitizer keeps the layout features HTML articles rely on", () => {
  const html = [
    `<style>.card > p { color: red }</style>`,
    `<section class="card grid md:grid-cols-2" id="intro" style="color: red" data-kind="a" aria-label="Intro">`,
    `<h2 id="setup" class="text-xl">Setup</h2><code class="px-1">x</code>`,
    `<a href="#setup">jump</a><a href="/zh/wiki/home">home</a>`,
    `<img src="https://cdn.test/a.png" alt="a" width="10" loading="lazy">`,
    `<table><tbody><tr><td colspan="2">cell</td></tr></tbody></table>`,
    `<details open><summary>More</summary><p>text</p></details>`,
    `</section>`,
  ].join("");
  const output = sanitizeArticleHtml(html);

  assert.match(output, /<style>\.card > p \{ color: red \}<\/style>/);
  assert.match(output, /class="card grid md:grid-cols-2"/);
  assert.match(output, /style="color: red"/);
  assert.match(output, /data-kind="a"/);
  assert.match(output, /aria-label="Intro"/);
  assert.match(output, /<h2 id="setup" class="text-xl">|<h2 class="text-xl" id="setup">/);
  assert.match(output, /<code class="px-1">/);
  assert.match(output, /href="#setup"/);
  assert.match(output, /href="\/zh\/wiki\/home"/);
  assert.match(output, /src="https:\/\/cdn\.test\/a\.png"/);
  assert.match(output, /colspan="2"/);
  assert.match(output, /<details open>/);
});

test("sanitizer keeps static svg with its case-sensitive names", () => {
  const output = sanitizeArticleHtml(
    `<svg viewBox="0 0 10 10"><defs><linearGradient id="g"><stop offset="0" stop-color="red"/></linearGradient></defs><path d="M0 0h10" stroke-width="2" fill="url(#g)"/></svg>`,
  );

  assert.match(output, /viewBox="0 0 10 10"/);
  assert.match(output, /<linearGradient id="g">/);
  assert.match(output, /stop-color="red"/);
  assert.match(output, /stroke-width="2"/);
});

test("sanitizer sandboxes https embeds and hardens new-tab links", () => {
  const output = sanitizeArticleHtml(
    `<iframe src="https://player.bilibili.com/player.html?bvid=1" width="640" allowfullscreen></iframe><a href="https://x.test" target="_blank">x</a>`,
  );

  assert.match(output, /src="https:\/\/player\.bilibili\.com\/player\.html\?bvid=1"/);
  assert.match(output, /sandbox="[^"]*allow-scripts[^"]*"/);
  assert.doesNotMatch(output, /allow-top-navigation/);
  assert.match(output, /rel="noopener noreferrer"/);
});

test("sanitizer stops content from covering the site chrome", () => {
  const output = sanitizeArticleHtml(
    `<style>@import url(https://x.test/a.css); .a{position:fixed}</style><div style="position: fixed; top: 0">x</div>`,
  );

  assert.doesNotMatch(output, /fixed|@import/);
});

test("sanitizer shows unparsable input as text instead of failing the page", (t) => {
  t.mock.method(console, "error", () => undefined);

  assert.equal(
    sanitizeArticleHtml("<svg><template><b>x</b>"),
    "&lt;svg&gt;&lt;template&gt;&lt;b&gt;x&lt;/b&gt;",
  );
});
