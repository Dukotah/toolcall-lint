import { test } from "node:test";
import assert from "node:assert/strict";
import { jsonTypeOf, matchesType, matchesAnyType, describeType } from "../src/jsonType.js";

test("jsonTypeOf classifies primitives", () => {
  assert.equal(jsonTypeOf(null), "null");
  assert.equal(jsonTypeOf(true), "boolean");
  assert.equal(jsonTypeOf(false), "boolean");
  assert.equal(jsonTypeOf("x"), "string");
  assert.equal(jsonTypeOf(""), "string");
});

test("jsonTypeOf distinguishes integer from number", () => {
  assert.equal(jsonTypeOf(3), "integer");
  assert.equal(jsonTypeOf(-7), "integer");
  assert.equal(jsonTypeOf(0), "integer");
  assert.equal(jsonTypeOf(3.5), "number");
  assert.equal(jsonTypeOf(-0.1), "number");
});

test("jsonTypeOf handles arrays and objects (not typeof object)", () => {
  assert.equal(jsonTypeOf([]), "array");
  assert.equal(jsonTypeOf([1, 2]), "array");
  assert.equal(jsonTypeOf({}), "object");
  assert.equal(jsonTypeOf({ a: 1 }), "object");
});

test("matchesType number vs integer", () => {
  assert.ok(matchesType(3, "integer"));
  assert.ok(matchesType(3, "number"));
  assert.ok(!matchesType(3.5, "integer"));
  assert.ok(matchesType(3.5, "number"));
});

test("matchesType booleans are never numbers", () => {
  assert.ok(!matchesType(true, "number"));
  assert.ok(!matchesType(true, "integer"));
  assert.ok(matchesType(true, "boolean"));
});

test("matchesType null and object separation", () => {
  assert.ok(matchesType(null, "null"));
  assert.ok(!matchesType(null, "object"));
  assert.ok(!matchesType([], "object"));
  assert.ok(matchesType([], "array"));
});

test("matchesType rejects non-finite numbers", () => {
  assert.ok(!matchesType(NaN, "number"));
  assert.ok(!matchesType(Infinity, "number"));
  assert.ok(!matchesType(-Infinity, "integer"));
});

test("matchesAnyType with array of types", () => {
  assert.ok(matchesAnyType(null, ["string", "null"]));
  assert.ok(matchesAnyType("x", ["string", "null"]));
  assert.ok(!matchesAnyType(3, ["string", "null"]));
  assert.ok(matchesAnyType(3, "integer"));
});

test("describeType human labels", () => {
  assert.equal(describeType(3), "number (integer)");
  assert.equal(describeType(3.5), "number");
  assert.equal(describeType(null), "null");
  assert.equal(describeType([]), "array");
  assert.equal(describeType({}), "object");
});
