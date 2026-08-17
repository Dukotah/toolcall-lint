import { test } from "node:test";
import assert from "node:assert/strict";
import { lint, safeParseJSON } from "../src/lint.js";
import { EXAMPLES, getExample } from "../src/examples.js";

test("safeParseJSON valid", () => {
  const r = safeParseJSON('{"a":1}');
  assert.ok(r.ok);
  assert.deepEqual(r.value, { a: 1 });
});
test("safeParseJSON invalid", () => {
  const r = safeParseJSON("{bad}");
  assert.ok(!r.ok);
  assert.ok(r.error);
});
test("safeParseJSON empty", () => {
  assert.equal(safeParseJSON("").error, "empty input");
  assert.equal(safeParseJSON("   ").error, "empty input");
});

test("lint fatal on empty schema", () => {
  const r = lint({ schemaText: "", responseText: "{}" });
  assert.ok(r.fatal);
});
test("lint fatal on malformed schema JSON", () => {
  const r = lint({ schemaText: "{oops", responseText: "{}" });
  assert.ok(/not valid JSON/.test(r.fatal));
});
test("lint fatal on malformed response JSON", () => {
  const r = lint({ schemaText: "{}", responseText: "{oops" });
  assert.ok(/not valid JSON/.test(r.fatal));
});

// ---------- examples ----------
for (const ex of EXAMPLES) {
  test(`example "${ex.id}" schema+response are valid JSON`, () => {
    assert.ok(safeParseJSON(ex.schema).ok);
    assert.ok(safeParseJSON(ex.response).ok);
  });
}

test("claude-valid example PASSES", () => {
  const ex = getExample("claude-valid");
  const r = lint({ schemaText: ex.schema, responseText: ex.response });
  assert.ok(r.ok);
  assert.equal(r.valid, true);
  assert.equal(r.errors.length, 0);
  assert.equal(r.schemaFormat, "claude");
  assert.equal(r.responseFormat, "claude");
});
test("claude-broken example FAILS with expected findings", () => {
  const ex = getExample("claude-broken");
  const r = lint({ schemaText: ex.schema, responseText: ex.response });
  assert.equal(r.valid, false);
  // unit=kelvin bad-enum, days=14 out-of-range, verbose extra
  assert.ok(r.errors.some((e) => e.status === "bad-enum" && e.path === "unit"));
  assert.ok(r.errors.some((e) => e.status === "out-of-range" && e.path === "days"));
  assert.ok(r.errors.some((e) => e.status === "extra" && e.path === "verbose"));
});
test("openai-valid example PASSES and parses stringified args", () => {
  const ex = getExample("openai-valid");
  const r = lint({ schemaText: ex.schema, responseText: ex.response });
  assert.ok(r.valid);
  assert.deepEqual(r.args.tags, ["auth", "p1"]);
  assert.ok(r.warnings.some((w) => /JSON string/i.test(w)));
});
test("openai-broken example FAILS with type + enum + extra + dup", () => {
  const ex = getExample("openai-broken");
  const r = lint({ schemaText: ex.schema, responseText: ex.response });
  assert.equal(r.valid, false);
  assert.ok(r.errors.some((e) => e.status === "bad-enum" && e.path === "priority"));
  assert.ok(r.errors.some((e) => e.status === "wrong-type" && e.path === "assignee_id"));
  assert.ok(r.errors.some((e) => e.status === "extra" && e.path === "severity"));
  assert.ok(r.errors.some((e) => e.status === "too-short" && e.path === "title"));
  assert.ok(r.errors.some((e) => e.keyword === "uniqueItems"));
});
test("openai-broken auto-correction improves validity", () => {
  const ex = getExample("openai-broken");
  const r = lint({ schemaText: ex.schema, responseText: ex.response });
  // assignee_id "42" -> 42, severity dropped
  assert.equal(r.corrected.assignee_id, 42);
  assert.ok(!("severity" in r.corrected));
});
test("gemini-valid example PASSES", () => {
  const ex = getExample("gemini-valid");
  const r = lint({ schemaText: ex.schema, responseText: ex.response });
  assert.ok(r.valid);
  assert.equal(r.responseFormat, "gemini");
});
test("gemini-broken example FAILS incl name mismatch", () => {
  const ex = getExample("gemini-broken");
  const r = lint({ schemaText: ex.schema, responseText: ex.response });
  assert.equal(r.valid, false);
  assert.equal(r.toolName, "schedule_meeting");
  assert.equal(r.calledName, "book_meeting");
  // name mismatch should produce an error hint
  assert.ok(r.hints.some((h) => h.severity === "error" && /book_meeting/.test(h.text)));
});

// ---------- cross-provider mixing ----------
test("name mismatch alone makes result invalid", () => {
  const schemaText = JSON.stringify({ name: "foo", input_schema: { type: "object", properties: {} } });
  const responseText = JSON.stringify({ type: "tool_use", name: "bar", input: {} });
  const r = lint({ schemaText, responseText });
  assert.equal(r.valid, false);
  assert.ok(r.hints.some((h) => /bar/.test(h.text) && /foo/.test(h.text)));
});
test("matching names + valid args passes", () => {
  const schemaText = JSON.stringify({ name: "foo", input_schema: { type: "object", properties: { a: { type: "string" } }, required: ["a"] } });
  const responseText = JSON.stringify({ type: "tool_use", name: "foo", input: { a: "x" } });
  const r = lint({ schemaText, responseText });
  assert.ok(r.valid);
});

// ---------- raw schema paste ----------
test("raw JSON schema + fragment works", () => {
  const schemaText = JSON.stringify({ type: "object", properties: { n: { type: "integer" } }, required: ["n"] });
  const responseText = JSON.stringify({ input: { n: 5 } });
  const r = lint({ schemaText, responseText, schemaFormat: "raw" });
  assert.ok(r.ok);
  assert.ok(r.valid);
});

// ---------- fatal when tool call absent ----------
test("response with no tool call is fatal but still reports", () => {
  const schemaText = JSON.stringify({ name: "foo", input_schema: { type: "object" } });
  const responseText = JSON.stringify({ content: [{ type: "text", text: "no tool here" }] });
  const r = lint({ schemaText, responseText });
  assert.ok(r.fatal);
});
