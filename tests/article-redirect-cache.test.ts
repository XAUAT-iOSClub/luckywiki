import test, { beforeEach } from "node:test";
import assert from "node:assert/strict";
import {
  clearWikiPathResolutionCache,
  WIKI_PATH_RESOLUTION_CACHE_MAX_STALE_MS as MAX_STALE,
  WIKI_PATH_RESOLUTION_CACHE_TTL_MS as TTL,
  type WikiPathResolution,
} from "@/lib/articles/redirect-decision";
import { resolveWikiPath } from "@/lib/articles/redirects";

const none: WikiPathResolution = { type: "none" };
const moved: WikiPathResolution = { type: "redirect", path: "guide/new" };

beforeEach(() => clearWikiPathResolutionCache());

test("a warm page is answered from cache and refreshed in the background", async (t) => {
  t.mock.timers.enable({ apis: ["Date"], now: 0 });
  let answer: WikiPathResolution = none as WikiPathResolution;
  let lookups = 0;
  const background: Promise<unknown>[] = [];
  const resolve = () =>
    resolveWikiPath("guide/old", {
      lookup: async () => {
        lookups += 1;
        return answer;
      },
      waitUntil: (promise) => void background.push(promise),
    });

  assert.deepEqual(await resolve(), none);
  assert.deepEqual(await resolve(), none);
  assert.equal(lookups, 1);

  answer = moved;
  t.mock.timers.setTime(TTL + 1);
  // Two readers of the stale entry share one lookup and do not wait for it.
  assert.deepEqual(await Promise.all([resolve(), resolve()]), [none, none]);
  assert.equal(lookups, 2);
  await Promise.all(background);

  assert.deepEqual(await resolve(), moved);
});

test("an entry nobody used for a while is looked up before it is trusted", async (t) => {
  t.mock.timers.enable({ apis: ["Date"], now: 0 });
  await resolveWikiPath("guide/old", { lookup: async () => none });
  t.mock.timers.setTime(MAX_STALE + 1);

  assert.deepEqual(
    await resolveWikiPath("guide/old", {
      lookup: async () => moved,
      waitUntil: () => assert.fail("must not answer from the expired entry"),
    }),
    moved,
  );
});

test("a failed background refresh keeps the page available", async (t) => {
  t.mock.method(console, "error", () => undefined);
  t.mock.timers.enable({ apis: ["Date"], now: 0 });
  await resolveWikiPath("guide/a", { lookup: async () => none });
  t.mock.timers.setTime(TTL + 1);
  let refresh: Promise<unknown> | undefined;

  assert.deepEqual(
    await resolveWikiPath("guide/a", {
      lookup: async () => {
        throw new Error("database down");
      },
      waitUntil: (promise) => void (refresh = promise),
    }),
    none,
  );
  await assert.doesNotReject(refresh!);
});
