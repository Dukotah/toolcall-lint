import { test } from "node:test";
import assert from "node:assert/strict";
import { validate } from "../src/validate.js";

// A data-driven torture matrix. Each row: [name, schema, value, expectValid,
// expectedErrorPaths?]. Every row asserts validity AND (for invalid rows) that
// each expected path shows up in the findings — many assertions per row.

const CASES = [
  // ---- type matrix (every JSON type against every schema type) ----
  ["str ok", { type: "string" }, "a", true],
  ["str vs int", { type: "string" }, 1, false, [""]],
  ["str vs num", { type: "string" }, 1.5, false, [""]],
  ["str vs bool", { type: "string" }, true, false, [""]],
  ["str vs null", { type: "string" }, null, false, [""]],
  ["str vs arr", { type: "string" }, [], false, [""]],
  ["str vs obj", { type: "string" }, {}, false, [""]],
  ["int ok", { type: "integer" }, 7, true],
  ["int vs float", { type: "integer" }, 7.5, false, [""]],
  ["int vs str", { type: "integer" }, "7", false, [""]],
  ["int vs bool", { type: "integer" }, true, false, [""]],
  ["num ok int", { type: "number" }, 7, true],
  ["num ok float", { type: "number" }, 7.5, true],
  ["num vs str", { type: "number" }, "7", false, [""]],
  ["bool ok", { type: "boolean" }, false, true],
  ["bool vs 0", { type: "boolean" }, 0, false, [""]],
  ["null ok", { type: "null" }, null, true],
  ["null vs 0", { type: "null" }, 0, false, [""]],
  ["arr ok", { type: "array" }, [1], true],
  ["arr vs obj", { type: "array" }, {}, false, [""]],
  ["obj ok", { type: "object" }, { a: 1 }, true],
  ["obj vs arr", { type: "object" }, [], false, [""]],
  ["obj vs null", { type: "object" }, null, false, [""]],

  // ---- nullable unions ----
  ["nullable str null", { type: ["string", "null"] }, null, true],
  ["nullable str str", { type: ["string", "null"] }, "x", true],
  ["nullable str num", { type: ["string", "null"] }, 1, false, [""]],

  // ---- required within nested ----
  [
    "nested required present",
    { type: "object", properties: { a: { type: "object", properties: { b: { type: "string" } }, required: ["b"] } }, required: ["a"] },
    { a: { b: "x" } },
    true,
  ],
  [
    "nested required missing",
    { type: "object", properties: { a: { type: "object", properties: { b: { type: "string" } }, required: ["b"] } }, required: ["a"] },
    { a: {} },
    false,
    ["a.b"],
  ],
  [
    "top required missing",
    { type: "object", properties: { a: { type: "string" } }, required: ["a"] },
    {},
    false,
    ["a"],
  ],

  // ---- additionalProperties false ----
  [
    "extra flagged",
    { type: "object", properties: { a: {} }, additionalProperties: false },
    { a: 1, b: 2 },
    false,
    ["b"],
  ],
  [
    "extra allowed by default",
    { type: "object", properties: { a: {} } },
    { a: 1, b: 2 },
    true,
  ],
  [
    "multiple extras",
    { type: "object", properties: { a: {} }, additionalProperties: false },
    { a: 1, x: 2, y: 3, z: 4 },
    false,
    ["x", "y", "z"],
  ],

  // ---- enum mixed types ----
  ["enum mixed hit num", { enum: [1, "a", true, null] }, 1, true],
  ["enum mixed hit str", { enum: [1, "a", true, null] }, "a", true],
  ["enum mixed hit bool", { enum: [1, "a", true, null] }, true, true],
  ["enum mixed hit null", { enum: [1, "a", true, null] }, null, true],
  ["enum mixed miss", { enum: [1, "a", true, null] }, "b", false, [""]],
  ["enum object member", { enum: [{ k: 1 }] }, { k: 1 }, true],
  ["enum object miss", { enum: [{ k: 1 }] }, { k: 2 }, false, [""]],

  // ---- nested arrays of objects ----
  [
    "arr of obj ok",
    { type: "array", items: { type: "object", properties: { id: { type: "integer" } }, required: ["id"] } },
    [{ id: 1 }, { id: 2 }],
    true,
  ],
  [
    "arr of obj bad element",
    { type: "array", items: { type: "object", properties: { id: { type: "integer" } }, required: ["id"] } },
    [{ id: 1 }, { id: "x" }],
    false,
    ["[1].id"],
  ],
  [
    "arr of obj missing in element",
    { type: "array", items: { type: "object", properties: { id: { type: "integer" } }, required: ["id"] } },
    [{ id: 1 }, {}],
    false,
    ["[1].id"],
  ],
  [
    "matrix arr of arr",
    { type: "array", items: { type: "array", items: { type: "integer" } } },
    [[1, 2], [3, "x"]],
    false,
    ["[1][1]"],
  ],

  // ---- numeric bounds ----
  ["min ok", { minimum: 0 }, 0, true],
  ["min fail", { minimum: 0 }, -1, false, [""]],
  ["max fail", { maximum: 10 }, 11, false, [""]],
  ["exclusiveMin fail", { exclusiveMinimum: 0 }, 0, false, [""]],
  ["exclusiveMax fail", { exclusiveMaximum: 10 }, 10, false, [""]],
  ["multipleOf ok", { multipleOf: 3 }, 9, true],
  ["multipleOf fail", { multipleOf: 3 }, 10, false, [""]],

  // ---- string bounds ----
  ["minLength fail", { type: "string", minLength: 5 }, "abc", false, [""]],
  ["maxLength fail", { type: "string", maxLength: 2 }, "abc", false, [""]],
  ["pattern ok", { type: "string", pattern: "^\\d+$" }, "123", true],
  ["pattern fail", { type: "string", pattern: "^\\d+$" }, "12a", false, [""]],

  // ---- array bounds ----
  ["minItems fail", { type: "array", minItems: 2 }, [1], false, [""]],
  ["maxItems fail", { type: "array", maxItems: 1 }, [1, 2], false, [""]],
  ["uniqueItems fail", { type: "array", uniqueItems: true }, [1, 1], false],

  // ---- anyOf / oneOf / not ----
  ["anyOf hit", { anyOf: [{ type: "string" }, { type: "integer" }] }, 5, true],
  ["anyOf miss", { anyOf: [{ type: "string" }, { type: "integer" }] }, true, false, [""]],
  ["oneOf single", { oneOf: [{ type: "string" }, { type: "integer" }] }, "x", true],
  ["not ok", { not: { type: "string" } }, 5, true],
  ["not fail", { not: { type: "string" } }, "x", false, [""]],

  // ---- const ----
  ["const ok", { const: "fixed" }, "fixed", true],
  ["const fail", { const: "fixed" }, "other", false, [""]],

  // ---- hostile / unicode ----
  ["unicode key required", { type: "object", properties: { "café": { type: "string" } }, required: ["café"] }, { "café": "x" }, true],
  ["unicode value length", { type: "string", minLength: 3 }, "é😀", false, [""]],
  ["empty object ok", {}, { anything: [1, { deep: true }] }, true],
  ["empty string enum", { enum: [""] }, "", true],
  ["zero vs false enum", { enum: [0] }, false, false, [""]],
];

for (const [name, schema, value, expectValid, expectedPaths] of CASES) {
  test(`torture: ${name}`, () => {
    const r = validate(schema, value);
    assert.equal(r.valid, expectValid, `validity for "${name}" — errors: ${JSON.stringify(r.errors)}`);
    if (!expectValid && Array.isArray(expectedPaths)) {
      for (const p of expectedPaths) {
        assert.ok(
          r.errors.some((e) => e.path === p),
          `expected an error at path "${p}" for "${name}", got paths: ${JSON.stringify(r.errors.map((e) => e.path))}`
        );
      }
    }
    // Every finding must have the documented shape.
    for (const f of r.findings) {
      assert.ok(typeof f.path === "string", "finding.path is string");
      assert.ok(typeof f.status === "string", "finding.status is string");
      assert.ok(typeof f.message === "string" && f.message.length > 0, "finding.message present");
    }
  });
}

test("torture matrix covers a broad case count", () => {
  assert.ok(CASES.length >= 60, `expected 60+ torture cases, have ${CASES.length}`);
});
