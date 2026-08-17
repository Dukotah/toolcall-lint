import { test } from "node:test";
import assert from "node:assert/strict";
import { autoCorrect } from "../src/correct.js";
import { validate } from "../src/validate.js";

function actions(changes) {
  return changes.map((c) => c.action);
}

test("coerce numeric string to number", () => {
  const schema = { type: "object", properties: { age: { type: "integer" } } };
  const { corrected, changes } = autoCorrect(schema, { age: "42" });
  assert.equal(corrected.age, 42);
  assert.ok(actions(changes).includes("coerce-string-to-number"));
});
test("does not coerce non-numeric string", () => {
  const schema = { type: "object", properties: { age: { type: "integer" } } };
  const { corrected } = autoCorrect(schema, { age: "old" });
  assert.equal(corrected.age, "old");
});
test("does not fabricate integer from float string", () => {
  const schema = { type: "object", properties: { n: { type: "integer" } } };
  const { corrected } = autoCorrect(schema, { n: "1.5" });
  assert.equal(corrected.n, "1.5");
});
test("coerce string true/false to boolean", () => {
  const schema = { type: "object", properties: { flag: { type: "boolean" } } };
  assert.equal(autoCorrect(schema, { flag: "true" }).corrected.flag, true);
  assert.equal(autoCorrect(schema, { flag: "false" }).corrected.flag, false);
  assert.equal(autoCorrect(schema, { flag: "yes" }).corrected.flag, "yes");
});
test("coerce number/bool to string", () => {
  const schema = { type: "object", properties: { id: { type: "string" } } };
  assert.equal(autoCorrect(schema, { id: 42 }).corrected.id, "42");
  assert.equal(autoCorrect(schema, { id: true }).corrected.id, "true");
});
test("drop extra properties when additionalProperties false", () => {
  const schema = { type: "object", properties: { a: {} }, additionalProperties: false };
  const { corrected, changes } = autoCorrect(schema, { a: 1, b: 2, c: 3 });
  assert.deepEqual(corrected, { a: 1 });
  assert.equal(changes.filter((c) => c.action === "drop-extra-property").length, 2);
});
test("keeps extras when additionalProperties not false", () => {
  const schema = { type: "object", properties: { a: {} } };
  const { corrected } = autoCorrect(schema, { a: 1, b: 2 });
  assert.deepEqual(corrected, { a: 1, b: 2 });
});
test("fill missing required with default", () => {
  const schema = { type: "object", properties: { unit: { type: "string", default: "celsius" } }, required: ["unit"] };
  const { corrected, changes } = autoCorrect(schema, {});
  assert.equal(corrected.unit, "celsius");
  assert.ok(actions(changes).includes("fill-missing-required"));
});
test("fill missing required with typed stub", () => {
  const schema = { type: "object", properties: { n: { type: "integer" }, s: { type: "string" }, b: { type: "boolean" }, a: { type: "array" } }, required: ["n", "s", "b", "a"] };
  const { corrected } = autoCorrect(schema, {});
  assert.equal(corrected.n, 0);
  assert.equal(corrected.s, "");
  assert.equal(corrected.b, false);
  assert.deepEqual(corrected.a, []);
});
test("fill missing required with first enum member", () => {
  const schema = { type: "object", properties: { unit: { type: "string", enum: ["c", "f"] } }, required: ["unit"] };
  assert.equal(autoCorrect(schema, {}).corrected.unit, "c");
});
test("snap enum case mismatch", () => {
  const schema = { type: "object", properties: { p: { type: "string", enum: ["high", "low"] } } };
  const { corrected, changes } = autoCorrect(schema, { p: "HIGH" });
  assert.equal(corrected.p, "high");
  assert.ok(actions(changes).includes("fix-enum-case"));
});
test("recurse into nested objects", () => {
  const schema = { type: "object", properties: { user: { type: "object", properties: { age: { type: "integer" } } } } };
  const { corrected } = autoCorrect(schema, { user: { age: "30" } });
  assert.equal(corrected.user.age, 30);
});
test("recurse into array items", () => {
  const schema = { type: "array", items: { type: "object", properties: { n: { type: "integer" } } } };
  const { corrected } = autoCorrect(schema, [{ n: "1" }, { n: "2" }]);
  assert.equal(corrected[0].n, 1);
  assert.equal(corrected[1].n, 2);
});
test("does not touch already-valid values", () => {
  const schema = { type: "object", properties: { a: { type: "integer" } } };
  const { corrected, changes } = autoCorrect(schema, { a: 5 });
  assert.deepEqual(corrected, { a: 5 });
  assert.equal(changes.length, 0);
});
test("correction round-trips: fixed output validates", () => {
  const schema = {
    type: "object",
    properties: {
      title: { type: "string" },
      priority: { type: "string", enum: ["low", "high"] },
      assignee_id: { type: "integer" },
    },
    required: ["title", "priority"],
    additionalProperties: false,
  };
  const broken = { title: "Bug", priority: "HIGH", assignee_id: "42", severity: 5 };
  const { corrected } = autoCorrect(schema, broken);
  const v = validate(schema, corrected);
  assert.ok(v.valid, `corrected should validate: ${JSON.stringify(corrected)} errors=${JSON.stringify(v.errors)}`);
});
test("non-object schema returns args untouched", () => {
  const { corrected, changes } = autoCorrect(null, { a: 1 });
  assert.deepEqual(corrected, { a: 1 });
  assert.equal(changes.length, 0);
});
