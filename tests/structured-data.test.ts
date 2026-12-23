import test from "node:test";
import assert from "node:assert/strict";
import { serializeJsonLd } from "@/lib/structured-data/serialize";

test("JSON-LD cannot be closed early by article text", () => {
  const data = { headline: `</script><script>alert(1)</script><!--` };
  const output = serializeJsonLd(data);

  assert.doesNotMatch(output, /</);
  assert.deepEqual(JSON.parse(output), data);
});
