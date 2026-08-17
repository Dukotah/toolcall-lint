import { test } from "node:test";
import assert from "node:assert/strict";
import { buildHints, providerCheatsheet } from "../src/hints.js";
import { validate } from "../src/validate.js";

test("name mismatch produces an error hint", () => {
  const hints = buildHints({ format: "claude", findings: [], schemaName: "a", calledName: "b" });
  assert.ok(hints.some((h) => h.severity === "error" && h.text.includes("a") && h.text.includes("b")));
});
test("no name mismatch when names match", () => {
  const hints = buildHints({ format: "claude", findings: [], schemaName: "a", calledName: "a" });
  assert.ok(!hints.some((h) => /dispatcher/.test(h.text)));
});
test("extra fields produce additionalProperties advice", () => {
  const findings = [{ path: "foo", status: "extra", keyword: "additionalProperties" }];
  const hints = buildHints({ format: "openai", findings });
  assert.ok(hints.some((h) => /additionalProperties/.test(h.text)));
});
test("missing required produces error hint", () => {
  const findings = [{ path: "location", status: "missing", keyword: "required" }];
  const hints = buildHints({ format: "claude", findings });
  assert.ok(hints.some((h) => h.severity === "error" && /location/.test(h.text)));
});
test("wrong-type produces JSON.parse reminder for OpenAI context", () => {
  const findings = [{ path: "n", status: "wrong-type", expected: "integer", got: "string" }];
  const hints = buildHints({ format: "openai", findings });
  assert.ok(hints.some((h) => /Type mismatch/.test(h.text)));
});
test("bad-enum produces enum advice", () => {
  const findings = [{ path: "unit", status: "bad-enum", keyword: "enum" }];
  const hints = buildHints({ format: "gemini", findings });
  assert.ok(hints.some((h) => /Enum violation/.test(h.text)));
});
test("warnings are surfaced as info hints", () => {
  const hints = buildHints({ format: "openai", findings: [], warnings: ["OpenAI returns arguments as a JSON string"] });
  assert.ok(hints.some((h) => h.severity === "info" && /JSON string/.test(h.text)));
});
test("unsupported keyword produces caveat hint", () => {
  const findings = [{ path: "", status: "unsupported", keyword: "$ref" }];
  const hints = buildHints({ format: "claude", findings });
  assert.ok(hints.some((h) => /\$ref/.test(h.text)));
});
test("out-of-range produces range advice", () => {
  const findings = [{ path: "days", status: "out-of-range", expected: "≤ 10" }];
  const hints = buildHints({ format: "claude", findings });
  assert.ok(hints.some((h) => /range/i.test(h.text) || /bound/i.test(h.text)));
});
test("no findings + matching names → no error hints", () => {
  const hints = buildHints({ format: "claude", findings: [], schemaName: "x", calledName: "x" });
  assert.ok(!hints.some((h) => h.severity === "error"));
});

test("hints derive consistently from a real validation run", () => {
  const schema = { type: "object", properties: { u: { type: "string", enum: ["a"] } }, required: ["u", "v"], additionalProperties: false };
  const v = validate(schema, { u: "z", extra: 1 });
  const hints = buildHints({ format: "openai", findings: v.findings, schemaName: "t", calledName: "t" });
  assert.ok(hints.some((h) => /Enum/.test(h.text)));
  assert.ok(hints.some((h) => /missing/i.test(h.text)));
  assert.ok(hints.some((h) => /additionalProperties/.test(h.text)));
});

test("provider cheatsheet has all three providers with parse notes", () => {
  assert.equal(providerCheatsheet.length, 3);
  const providers = providerCheatsheet.map((p) => p.provider);
  assert.ok(providers.some((p) => /Claude/.test(p)));
  assert.ok(providers.some((p) => /OpenAI/.test(p)));
  assert.ok(providers.some((p) => /Gemini/.test(p)));
  const openai = providerCheatsheet.find((p) => /OpenAI/.test(p.provider));
  assert.ok(/JSON\.parse/.test(openai.parseNote));
});
