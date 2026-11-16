import { test } from "node:test";
import assert from "node:assert/strict";
import { auditCss } from "./css-audit.mjs";
test("reports violations without counting selectors, strings, comments or reduced motion", () => {
  const result = auditCss(
    "/* #fff !important */ #abc {color:#fff; font-size:15px; z-index:999; display:none !important;} @media (prefers-reduced-motion: reduce) {* {transition:none !important}}",
  );
  assert.equal(result.important, 2);
  assert.equal(result.reducedMotionImportant, 1);
  assert.deepEqual(
    new Set(result.findings.map((f) => f.kind)),
    new Set([
      "raw-hex",
      "font-size-outside-tokens",
      "font-size-off-scale",
      "z-index-off-scale",
      "important",
    ]),
  );
});
test("permits semantic tokens, content theme files and responsive token typography", () => {
  assert.equal(
    auditCss(
      "a {color:var(--ink);font:400 max(var(--type-12),calc(var(--type-12) / 2))/1.3 sans-serif;z-index:var(--z-popover)}",
    ).findings.length,
    0,
  );
  assert.equal(
    auditCss(":root {--ink:#fff}", "src/styles/tokens.css").findings.length,
    0,
  );
  assert.equal(
    auditCss(".art {color:#fed;font-size:18px}", "src/features/tags/themes.css")
      .findings.length,
    0,
  );
});

test("rejects invented type sizes and accepts named media tokens", () => {
  assert.equal(
    auditCss("a {font-size:var(--type-99)}").findings[0].kind,
    "font-token-off-scale",
  );
  assert.equal(auditCss("a {color:var(--media-white)}").findings.length, 0);
});
