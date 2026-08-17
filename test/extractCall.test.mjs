import { test } from "node:test";
import assert from "node:assert/strict";
import { detectResponseFormat, extractCall } from "../src/extractCall.js";

// ---------- detection ----------
test("detect Claude full body", () => {
  const body = { content: [{ type: "text", text: "hi" }, { type: "tool_use", name: "t", input: {} }] };
  assert.equal(detectResponseFormat(body), "claude");
});
test("detect Claude fragment", () => {
  assert.equal(detectResponseFormat({ type: "tool_use", name: "t", input: {} }), "claude");
});
test("detect OpenAI full body", () => {
  assert.equal(detectResponseFormat({ choices: [{ message: { tool_calls: [] } }] }), "openai");
});
test("detect Gemini full body", () => {
  assert.equal(detectResponseFormat({ candidates: [{ content: { parts: [] } }] }), "gemini");
});
test("detect Gemini fragment", () => {
  assert.equal(detectResponseFormat({ functionCall: { name: "t", args: {} } }), "gemini");
});
test("detect unknown", () => {
  assert.equal(detectResponseFormat({ foo: "bar" }), "unknown");
  assert.equal(detectResponseFormat(null), "unknown");
});

// ---------- Claude extraction ----------
test("extract Claude tool_use input", () => {
  const body = {
    content: [
      { type: "text", text: "Let me look" },
      { type: "tool_use", id: "t1", name: "get_weather", input: { location: "SF" } },
    ],
  };
  const r = extractCall(body);
  assert.equal(r.format, "claude");
  assert.equal(r.name, "get_weather");
  assert.deepEqual(r.args, { location: "SF" });
  assert.equal(r.error, null);
});
test("Claude multiple tool_use warns and takes first", () => {
  const body = { content: [{ type: "tool_use", name: "a", input: {} }, { type: "tool_use", name: "b", input: {} }] };
  const r = extractCall(body);
  assert.equal(r.name, "a");
  assert.ok(r.warnings.some((w) => w.includes("2")));
});
test("Claude no tool_use is an error", () => {
  const r = extractCall({ content: [{ type: "text", text: "hi" }] });
  assert.ok(r.error);
});

// ---------- OpenAI stringified-arguments quirk ----------
test("OpenAI arguments string is JSON.parse'd and warned", () => {
  const body = {
    choices: [{ message: { tool_calls: [{ type: "function", function: { name: "f", arguments: '{"a":1,"b":"x"}' } }] } }],
  };
  const r = extractCall(body);
  assert.equal(r.format, "openai");
  assert.equal(r.name, "f");
  assert.deepEqual(r.args, { a: 1, b: "x" });
  assert.ok(r.warnings.some((w) => /JSON string/i.test(w)));
  assert.equal(typeof r.argsRaw, "string");
});
test("OpenAI arguments that is invalid JSON reports error", () => {
  const body = { choices: [{ message: { tool_calls: [{ function: { name: "f", arguments: "{not json}" } }] } }] };
  const r = extractCall(body);
  assert.ok(r.error);
  assert.ok(/not valid JSON/i.test(r.error));
});
test("OpenAI legacy function_call", () => {
  const body = { choices: [{ message: { function_call: { name: "f", arguments: '{"x":true}' } } }] };
  const r = extractCall(body);
  assert.equal(r.name, "f");
  assert.deepEqual(r.args, { x: true });
});
test("OpenAI multiple tool_calls warns", () => {
  const body = {
    choices: [{ message: { tool_calls: [
      { function: { name: "a", arguments: "{}" } },
      { function: { name: "b", arguments: "{}" } },
    ] } }],
  };
  const r = extractCall(body);
  assert.equal(r.name, "a");
  assert.ok(r.warnings.some((w) => w.includes("2")));
});
test("OpenAI fragment: bare tool_call object", () => {
  const r = extractCall({ type: "function", function: { name: "f", arguments: '{"a":1}' } });
  assert.equal(r.name, "f");
  assert.deepEqual(r.args, { a: 1 });
});
test("OpenAI already-object arguments accepted with note", () => {
  const body = { choices: [{ message: { tool_calls: [{ function: { name: "f", arguments: { a: 1 } } }] } }] };
  const r = extractCall(body);
  assert.deepEqual(r.args, { a: 1 });
  assert.ok(r.warnings.some((w) => /already an object/i.test(w)));
});
test("OpenAI empty arguments string parses to {}", () => {
  const body = { choices: [{ message: { tool_calls: [{ function: { name: "f", arguments: "{}" } }] } }] };
  const r = extractCall(body);
  assert.deepEqual(r.args, {});
});

// ---------- Gemini extraction ----------
test("extract Gemini functionCall args", () => {
  const body = {
    candidates: [{ content: { role: "model", parts: [{ functionCall: { name: "sched", args: { start: "x" } } }] } }],
  };
  const r = extractCall(body);
  assert.equal(r.format, "gemini");
  assert.equal(r.name, "sched");
  assert.deepEqual(r.args, { start: "x" });
});
test("Gemini skips text parts to find functionCall", () => {
  const body = {
    candidates: [{ content: { parts: [{ text: "thinking" }, { functionCall: { name: "f", args: { a: 1 } } }] } }],
  };
  const r = extractCall(body);
  assert.equal(r.name, "f");
});
test("Gemini fragment", () => {
  const r = extractCall({ functionCall: { name: "f", args: { a: 1 } } });
  assert.equal(r.name, "f");
});
test("Gemini no functionCall errors", () => {
  const r = extractCall({ candidates: [{ content: { parts: [{ text: "no call" }] } }] });
  assert.ok(r.error);
});

// ---------- manual override ----------
test("manual override forces extractor path", () => {
  // A body that would auto-detect openai, forced to claude → should fail gracefully
  const body = { choices: [{ message: { tool_calls: [{ function: { name: "f", arguments: "{}" } }] } }] };
  const r = extractCall(body, "claude");
  assert.equal(r.format, "claude");
  assert.ok(r.error);
});

// ---------- hostile input ----------
test("unknown body returns error not throw", () => {
  const r = extractCall({ totally: "unrelated" });
  assert.ok(r.error);
});
test("null args in Claude is preserved (not treated as missing call)", () => {
  const r = extractCall({ type: "tool_use", name: "f", input: null });
  assert.equal(r.name, "f");
  assert.equal(r.args, null);
});
