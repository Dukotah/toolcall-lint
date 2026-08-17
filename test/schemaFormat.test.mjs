import { test } from "node:test";
import assert from "node:assert/strict";
import { detectSchemaFormat, extractToolSchema } from "../src/schemaFormat.js";

test("detect Claude by input_schema", () => {
  assert.equal(detectSchemaFormat({ name: "x", input_schema: { type: "object" } }), "claude");
});
test("detect OpenAI by type=function", () => {
  assert.equal(detectSchemaFormat({ type: "function", function: { name: "x", parameters: {} } }), "openai");
});
test("detect Gemini by functionDeclarations array", () => {
  assert.equal(detectSchemaFormat({ functionDeclarations: [{ name: "x", parameters: {} }] }), "gemini");
});
test("detect raw JSON Schema", () => {
  assert.equal(detectSchemaFormat({ type: "object", properties: {} }), "raw");
});
test("detect unknown for garbage", () => {
  assert.equal(detectSchemaFormat(42), "unknown");
  assert.equal(detectSchemaFormat(null), "unknown");
  assert.equal(detectSchemaFormat([]), "unknown");
});

test("extract Claude schema + name", () => {
  const def = { name: "get_weather", description: "d", input_schema: { type: "object", properties: { a: {} } } };
  const r = extractToolSchema(def);
  assert.equal(r.format, "claude");
  assert.equal(r.name, "get_weather");
  assert.deepEqual(r.schema, { type: "object", properties: { a: {} } });
});
test("extract OpenAI (tools) schema + name", () => {
  const def = { type: "function", function: { name: "create_ticket", parameters: { type: "object" } } };
  const r = extractToolSchema(def);
  assert.equal(r.format, "openai");
  assert.equal(r.name, "create_ticket");
  assert.deepEqual(r.schema, { type: "object" });
});
test("extract OpenAI legacy (name+parameters)", () => {
  const def = { name: "legacy_fn", parameters: { type: "object" } };
  const r = extractToolSchema(def);
  assert.equal(r.name, "legacy_fn");
  assert.deepEqual(r.schema, { type: "object" });
});
test("extract Gemini functionDeclaration", () => {
  const def = { name: "schedule", parameters: { type: "object" } };
  const r = extractToolSchema(def, "gemini");
  assert.equal(r.format, "gemini");
  assert.equal(r.name, "schedule");
});
test("extract Gemini from functionDeclarations wrapper notes count", () => {
  const def = { functionDeclarations: [{ name: "a", parameters: {} }, { name: "b", parameters: {} }] };
  const r = extractToolSchema(def);
  assert.equal(r.format, "gemini");
  assert.equal(r.name, "a");
  assert.ok(r.note && r.note.includes("2"));
});
test("manual override wins over auto-detect", () => {
  const def = { name: "x", parameters: { type: "object" } };
  const r = extractToolSchema(def, "gemini");
  assert.equal(r.format, "gemini");
});
test("raw schema fallback", () => {
  const r = extractToolSchema({ type: "object", properties: { a: { type: "string" } } });
  assert.equal(r.format, "raw");
  assert.ok(r.schema);
});
test("unknown returns null schema with note", () => {
  const r = extractToolSchema(12345);
  assert.equal(r.format, "unknown");
  assert.equal(r.schema, null);
  assert.ok(r.note);
});
test("tools[] array wrapper is unwrapped", () => {
  const def = { tools: [{ type: "function", function: { name: "t", parameters: { type: "object" } } }] };
  const r = extractToolSchema(def);
  assert.equal(r.name, "t");
  assert.deepEqual(r.schema, { type: "object" });
});
test("missing input_schema/parameters yields null schema", () => {
  const r = extractToolSchema({ name: "x", input_schema: "not-an-object" });
  assert.equal(r.schema, null);
});
