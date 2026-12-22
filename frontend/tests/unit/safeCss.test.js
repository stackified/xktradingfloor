// Author CSS inside <style> must not be able to close the tag in the
// prerendered static HTML. Run with: npm run test:unit
import test from "node:test";
import assert from "node:assert/strict";
import { cssForStyleTag } from "../../src/utils/safeCss.js";

test("CSS cannot close the style tag", () => {
  const out = cssForStyleTag('.a::after{content:"</style><script>alert(1)</script>"}');
  assert.equal(out.includes("<"), false);
  assert.equal(/<\/style/i.test(out), false);
});

test("the escape is the CSS escape for the same character", () => {
  assert.equal(cssForStyleTag('a{background:url("data:image/svg+xml,<svg/>")}'), 'a{background:url("data:image/svg+xml,\\3c svg/>")}');
  assert.equal(cssForStyleTag(".x{color:red}"), ".x{color:red}");
  assert.equal(cssForStyleTag(undefined), "");
});
