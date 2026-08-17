import { test } from "node:test";
import assert from "node:assert/strict";
import { validate, deepEqual } from "../src/validate.js";

// Helpers for terse assertions.
function ok(schema, data) {
  const r = validate(schema, data);
  assert.ok(r.valid, `expected VALID but got errors: ${JSON.stringify(r.errors)}`);
  return r;
}
function bad(schema, data) {
  const r = validate(schema, data);
  assert.ok(!r.valid, `expected INVALID but validated: ${JSON.stringify(data)}`);
  return r;
}
function hasKeyword(r, kw) {
  return r.errors.some((e) => e.keyword === kw);
}
function hasStatus(r, status) {
  return r.errors.some((e) => e.status === status);
}
function findingAt(r, path) {
  return r.findings.find((f) => f.path === path);
}

// ---------- deepEqual ----------
test("deepEqual primitives", () => {
  assert.ok(deepEqual(1, 1));
  assert.ok(deepEqual("a", "a"));
  assert.ok(deepEqual(null, null));
  assert.ok(deepEqual(true, true));
  assert.ok(!deepEqual(1, "1"));
  assert.ok(!deepEqual(null, undefined));
  assert.ok(!deepEqual(0, false));
});
test("deepEqual nested structures order-independent", () => {
  assert.ok(deepEqual({ a: 1, b: 2 }, { b: 2, a: 1 }));
  assert.ok(deepEqual([1, [2, 3]], [1, [2, 3]]));
  assert.ok(!deepEqual([1, 2], [1, 2, 3]));
  assert.ok(!deepEqual({ a: 1 }, { a: 1, b: 2 }));
  assert.ok(deepEqual({ a: [{ x: 1 }] }, { a: [{ x: 1 }] }));
});
test("deepEqual NaN is not equal to itself (JSON has no NaN)", () => {
  assert.ok(!deepEqual(NaN, NaN));
});

// ---------- type ----------
test("type: string passes/fails", () => {
  ok({ type: "string" }, "hello");
  const r = bad({ type: "string" }, 42);
  assert.ok(hasKeyword(r, "type"));
  assert.ok(hasStatus(r, "wrong-type"));
});
test("type: integer rejects float, accepts whole", () => {
  ok({ type: "integer" }, 5);
  bad({ type: "integer" }, 5.5);
  ok({ type: "number" }, 5.5);
});
test("type: number rejects boolean and string", () => {
  bad({ type: "number" }, true);
  bad({ type: "number" }, "5");
});
test("type: array of allowed types (nullable)", () => {
  ok({ type: ["string", "null"] }, null);
  ok({ type: ["string", "null"] }, "x");
  bad({ type: ["string", "null"] }, 3);
});
test("type: object rejects arrays and null", () => {
  ok({ type: "object" }, {});
  bad({ type: "object" }, []);
  bad({ type: "object" }, null);
});

// ---------- required ----------
test("required: missing field reported with path", () => {
  const schema = { type: "object", properties: { a: { type: "string" } }, required: ["a"] };
  const r = bad(schema, {});
  assert.ok(hasStatus(r, "missing"));
  assert.ok(findingAt(r, "a"));
  assert.equal(findingAt(r, "a").status, "missing");
});
test("required: present passes", () => {
  ok({ type: "object", properties: { a: { type: "string" } }, required: ["a"] }, { a: "x" });
});
test("required: multiple missing all reported", () => {
  const schema = { type: "object", required: ["a", "b", "c"] };
  const r = bad(schema, { a: 1 });
  const missing = r.errors.filter((e) => e.status === "missing");
  assert.equal(missing.length, 2);
});

// ---------- properties nested ----------
test("nested object property validated with dotted path", () => {
  const schema = {
    type: "object",
    properties: { user: { type: "object", properties: { age: { type: "integer" } } } },
  };
  const r = bad(schema, { user: { age: "old" } });
  assert.ok(findingAt(r, "user.age"));
  assert.equal(findingAt(r, "user.age").status, "wrong-type");
});
test("required-within-nested object", () => {
  const schema = {
    type: "object",
    properties: {
      addr: { type: "object", properties: { zip: { type: "string" } }, required: ["zip"] },
    },
    required: ["addr"],
  };
  ok(schema, { addr: { zip: "94110" } });
  const r = bad(schema, { addr: {} });
  assert.ok(findingAt(r, "addr.zip"));
  assert.equal(findingAt(r, "addr.zip").status, "missing");
});

// ---------- additionalProperties ----------
test("additionalProperties false flags extras", () => {
  const schema = { type: "object", properties: { a: {} }, additionalProperties: false };
  ok(schema, { a: 1 });
  const r = bad(schema, { a: 1, b: 2, c: 3 });
  const extras = r.errors.filter((e) => e.status === "extra");
  assert.equal(extras.length, 2);
  assert.ok(findingAt(r, "b"));
});
test("additionalProperties true (default) allows extras", () => {
  ok({ type: "object", properties: { a: {} } }, { a: 1, z: 99 });
});
test("additionalProperties schema validates extra values", () => {
  const schema = { type: "object", properties: {}, additionalProperties: { type: "number" } };
  ok(schema, { a: 1, b: 2 });
  const r = bad(schema, { a: "no" });
  assert.ok(findingAt(r, "a"));
});

// ---------- enum ----------
test("enum accepts member, rejects non-member", () => {
  ok({ enum: ["a", "b", "c"] }, "b");
  const r = bad({ enum: ["a", "b"] }, "z");
  assert.ok(hasStatus(r, "bad-enum"));
});
test("enum of mixed types", () => {
  const schema = { enum: [1, "two", true, null, { k: 1 }] };
  ok(schema, 1);
  ok(schema, "two");
  ok(schema, true);
  ok(schema, null);
  ok(schema, { k: 1 });
  bad(schema, 2);
  bad(schema, "TWO");
  bad(schema, { k: 2 });
});
test("enum with nested-object member uses deep equality", () => {
  const schema = { enum: [{ a: [1, 2] }] };
  ok(schema, { a: [1, 2] });
  bad(schema, { a: [2, 1] });
});

// ---------- const ----------
test("const matches only exact value", () => {
  ok({ const: 42 }, 42);
  bad({ const: 42 }, 43);
  ok({ const: { x: 1 } }, { x: 1 });
  bad({ const: { x: 1 } }, { x: 2 });
});

// ---------- numeric bounds ----------
test("minimum / maximum inclusive", () => {
  ok({ type: "number", minimum: 1, maximum: 10 }, 1);
  ok({ type: "number", minimum: 1, maximum: 10 }, 10);
  bad({ type: "number", minimum: 1 }, 0);
  bad({ type: "number", maximum: 10 }, 11);
});
test("exclusiveMinimum / exclusiveMaximum", () => {
  bad({ exclusiveMinimum: 0 }, 0);
  ok({ exclusiveMinimum: 0 }, 0.1);
  bad({ exclusiveMaximum: 100 }, 100);
  ok({ exclusiveMaximum: 100 }, 99);
});
test("multipleOf", () => {
  ok({ multipleOf: 5 }, 15);
  bad({ multipleOf: 5 }, 12);
  ok({ multipleOf: 0.5 }, 2.5);
  bad({ multipleOf: 0.5 }, 2.3);
});

// ---------- string bounds ----------
test("minLength / maxLength count code points", () => {
  ok({ type: "string", minLength: 3 }, "abc");
  bad({ type: "string", minLength: 3 }, "ab");
  ok({ type: "string", maxLength: 3 }, "abc");
  bad({ type: "string", maxLength: 3 }, "abcd");
});
test("minLength counts astral code points correctly", () => {
  // "😀😀" is length 4 in UTF-16 but 2 code points.
  bad({ type: "string", minLength: 3 }, "😀😀");
  ok({ type: "string", minLength: 2 }, "😀😀");
});
test("pattern", () => {
  ok({ type: "string", pattern: "^[a-z]+$" }, "abc");
  const r = bad({ type: "string", pattern: "^[a-z]+$" }, "ABC");
  assert.ok(hasStatus(r, "pattern"));
});
test("invalid pattern in schema is a schema-error, not a crash", () => {
  const r = validate({ type: "string", pattern: "([" }, "x");
  assert.ok(r.errors.some((e) => e.status === "schema-error"));
});

// ---------- format (annotation-only) ----------
test("format never fails validation (email)", () => {
  const r = validate({ type: "string", format: "email" }, "not-an-email");
  assert.ok(r.valid, "format should not make it invalid");
  assert.ok(r.findings.some((f) => f.status === "format"));
});
test("format valid email produces no format finding", () => {
  const r = validate({ type: "string", format: "email" }, "a@b.co");
  assert.ok(r.valid);
  assert.ok(!r.findings.some((f) => f.status === "format"));
});

// ---------- arrays ----------
test("items applies to each element", () => {
  ok({ type: "array", items: { type: "integer" } }, [1, 2, 3]);
  const r = bad({ type: "array", items: { type: "integer" } }, [1, "x", 3]);
  assert.ok(findingAt(r, "[1]"));
});
test("nested arrays of objects", () => {
  const schema = {
    type: "array",
    items: { type: "object", properties: { id: { type: "integer" } }, required: ["id"] },
  };
  ok(schema, [{ id: 1 }, { id: 2 }]);
  const r = bad(schema, [{ id: 1 }, { id: "two" }, {}]);
  assert.ok(findingAt(r, "[1].id"));
  assert.ok(findingAt(r, "[2].id"));
  assert.equal(findingAt(r, "[2].id").status, "missing");
});
test("deeply nested array-of-array-of-object", () => {
  const schema = {
    type: "array",
    items: { type: "array", items: { type: "object", properties: { v: { type: "number" } }, required: ["v"] } },
  };
  ok(schema, [[{ v: 1 }], [{ v: 2 }, { v: 3 }]]);
  const r = bad(schema, [[{ v: 1 }], [{ v: "no" }]]);
  assert.ok(findingAt(r, "[1][0].v"));
});
test("minItems / maxItems / uniqueItems", () => {
  bad({ type: "array", minItems: 2 }, [1]);
  ok({ type: "array", minItems: 2 }, [1, 2]);
  bad({ type: "array", maxItems: 2 }, [1, 2, 3]);
  const r = bad({ type: "array", uniqueItems: true }, [1, 2, 1]);
  assert.ok(hasKeyword(r, "uniqueItems"));
});
test("uniqueItems with object duplicates", () => {
  bad({ type: "array", uniqueItems: true }, [{ a: 1 }, { a: 1 }]);
  ok({ type: "array", uniqueItems: true }, [{ a: 1 }, { a: 2 }]);
});
test("tuple items (array of schemas) validate positionally", () => {
  const schema = { type: "array", items: [{ type: "string" }, { type: "integer" }] };
  ok(schema, ["a", 1]);
  const r = bad(schema, [1, "a"]);
  assert.ok(findingAt(r, "[0]"));
  assert.ok(findingAt(r, "[1]"));
});
test("tuple with additionalItems false rejects overflow", () => {
  const schema = { type: "array", items: [{ type: "string" }], additionalItems: false };
  ok(schema, ["a"]);
  const r = bad(schema, ["a", "b"]);
  assert.ok(r.errors.some((e) => e.keyword === "additionalItems"));
});

// ---------- anyOf / oneOf / allOf / not ----------
test("anyOf matches at least one branch", () => {
  const schema = { anyOf: [{ type: "string" }, { type: "integer" }] };
  ok(schema, "x");
  ok(schema, 3);
  const r = bad(schema, true);
  assert.ok(hasKeyword(r, "anyOf"));
});
test("oneOf requires exactly one", () => {
  const schema = { oneOf: [{ type: "integer" }, { type: "number" }] };
  // 3 is both integer AND number → matches 2 → fails oneOf
  const r = bad(schema, 3);
  assert.ok(hasKeyword(r, "oneOf"));
  ok({ oneOf: [{ type: "string" }, { type: "integer" }] }, "x");
});
test("allOf must satisfy every branch", () => {
  const schema = { allOf: [{ type: "integer" }, { minimum: 10 }] };
  ok(schema, 10);
  bad(schema, 5);
  bad(schema, 10.5);
});
test("not inverts a sub-schema", () => {
  const schema = { not: { type: "string" } };
  ok(schema, 5);
  bad(schema, "x");
});

// ---------- unsupported keywords ----------
test("$ref is surfaced as unsupported, does not crash", () => {
  const r = validate({ $ref: "#/definitions/Foo" }, { anything: true });
  assert.ok(r.findings.some((f) => f.status === "unsupported" && f.keyword === "$ref"));
});
test("if/then/else flagged unsupported", () => {
  const r = validate({ if: { type: "string" }, then: {}, else: {} }, "x");
  assert.ok(r.findings.some((f) => f.status === "unsupported"));
});

// ---------- combined realistic schema ----------
test("realistic tool schema: all-valid input", () => {
  const schema = {
    type: "object",
    properties: {
      location: { type: "string", minLength: 1 },
      unit: { type: "string", enum: ["celsius", "fahrenheit"] },
      days: { type: "integer", minimum: 1, maximum: 10 },
      tags: { type: "array", items: { type: "string" }, uniqueItems: true },
    },
    required: ["location", "unit"],
    additionalProperties: false,
  };
  ok(schema, { location: "SF", unit: "celsius", days: 3, tags: ["a", "b"] });
});
test("realistic tool schema: multi-error input catches everything", () => {
  const schema = {
    type: "object",
    properties: {
      location: { type: "string", minLength: 1 },
      unit: { type: "string", enum: ["celsius", "fahrenheit"] },
      days: { type: "integer", minimum: 1, maximum: 10 },
    },
    required: ["location", "unit"],
    additionalProperties: false,
  };
  // unit bad-enum, days out-of-range, location missing, extra field
  const r = bad(schema, { unit: "kelvin", days: 99, extra: 1 });
  assert.ok(r.errors.some((e) => e.status === "missing" && e.path === "location"));
  assert.ok(r.errors.some((e) => e.status === "bad-enum" && e.path === "unit"));
  assert.ok(r.errors.some((e) => e.status === "out-of-range" && e.path === "days"));
  assert.ok(r.errors.some((e) => e.status === "extra" && e.path === "extra"));
  assert.equal(r.errors.length, 4);
});

// ---------- hostile / edge inputs ----------
test("empty schema {} validates anything", () => {
  ok({}, 1);
  ok({}, "x");
  ok({}, null);
  ok({}, { a: [1] });
});
test("boolean schema true/false", () => {
  ok(true, "anything");
  const r = bad(false, "anything");
  assert.ok(r.errors.some((e) => e.status === "schema-error"));
});
test("unicode keys and values validate", () => {
  const schema = { type: "object", properties: { "名前": { type: "string" } }, required: ["名前"] };
  ok(schema, { "名前": "太郎" });
  bad(schema, {});
});
test("prototype-pollution-y key is treated as a normal property", () => {
  const schema = { type: "object", additionalProperties: false, properties: { a: {} } };
  const data = JSON.parse('{"a":1,"__proto__":{"x":1}}');
  const r = validate(schema, data);
  // __proto__ from JSON.parse is an own enumerable prop; it should be flagged extra.
  assert.ok(!r.valid);
});
test("null data against object schema", () => {
  const r = bad({ type: "object", properties: { a: {} }, required: ["a"] }, null);
  assert.ok(hasStatus(r, "wrong-type"));
});
test("array data against object schema", () => {
  bad({ type: "object" }, [1, 2, 3]);
});
test("very deeply nested structure does not crash", () => {
  let schema = { type: "object", properties: {} };
  let node = schema;
  for (let i = 0; i < 40; i++) {
    node.properties.child = { type: "object", properties: {} };
    node = node.properties.child;
  }
  let data = {};
  let d = data;
  for (let i = 0; i < 40; i++) {
    d.child = {};
    d = d.child;
  }
  ok(schema, data);
});
test("large array validates in reasonable time", () => {
  const schema = { type: "array", items: { type: "integer" } };
  const big = Array.from({ length: 5000 }, (_, i) => i);
  ok(schema, big);
  big[2500] = "oops";
  const r = bad(schema, big);
  assert.ok(findingAt(r, "[2500]"));
});
