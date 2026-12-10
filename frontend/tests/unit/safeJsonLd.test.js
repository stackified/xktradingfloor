// FE-03: JSON-LD inside <script> must not be able to close the script tag.
// Run with: npm run test:unit
import test from "node:test";
import assert from "node:assert/strict";
import { safeJsonLd } from "../../src/utils/safeJsonLd.js";

test("a title with </script> cannot break out of the JSON-LD script", () => {
  const out = safeJsonLd({ headline: "</script><script>alert(1)</script>", note: "<!-- x -->" });
  assert.equal(out.includes("<"), false);
  assert.equal(out.includes(">"), false);
  assert.equal(/<\/script/i.test(out), false);
});

test("the output is still the same JSON data", () => {
  const data = { "@type": "Article", headline: "A < B & C > D </script>", n: 3, list: ["x", { y: "z" }] };
  assert.deepEqual(JSON.parse(safeJsonLd(data)), data);
});
