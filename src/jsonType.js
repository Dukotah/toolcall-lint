// jsonType.js — JSON Schema "type" semantics, hand-rolled. No DOM, no deps.
//
// JSON Schema draws a distinction between JS types and JSON types:
//   - There is no separate "integer" JS type; an integer is a number with no
//     fractional part.
//   - null is its own type (typeof null === "object" in JS, which we must not
//     leak into schema logic).
//   - Arrays are "array", not "object".
// This module centralizes those rules so the validator and coercer agree.

/**
 * Return the JSON Schema type name for a runtime value.
 * One of: "null" | "boolean" | "number" | "integer" | "string" |
 *         "array" | "object". "integer" is returned for whole numbers;
 * callers that only care about "number" should treat integer as a subtype.
 * @param {*} v
 * @returns {string}
 */
export function jsonTypeOf(v) {
  if (v === null) return "null";
  if (Array.isArray(v)) return "array";
  const t = typeof v;
  if (t === "number") {
    if (!Number.isFinite(v)) return "number"; // NaN/Infinity: still "number"-ish
    return Number.isInteger(v) ? "integer" : "number";
  }
  if (t === "boolean") return "boolean";
  if (t === "string") return "string";
  if (t === "object") return "object";
  // undefined, function, symbol, bigint — not valid JSON; report generically.
  return t;
}

/**
 * Does a value satisfy a single JSON Schema type name?
 * "integer" matches only whole finite numbers; "number" matches any finite
 * number (including integers). Booleans never count as numbers.
 * @param {*} v
 * @param {string} typeName
 * @returns {boolean}
 */
export function matchesType(v, typeName) {
  switch (typeName) {
    case "null":
      return v === null;
    case "boolean":
      return typeof v === "boolean";
    case "integer":
      return typeof v === "number" && Number.isFinite(v) && Number.isInteger(v);
    case "number":
      return typeof v === "number" && Number.isFinite(v);
    case "string":
      return typeof v === "string";
    case "array":
      return Array.isArray(v);
    case "object":
      return v !== null && typeof v === "object" && !Array.isArray(v);
    default:
      return false;
  }
}

/**
 * A schema's "type" keyword may be a string or an array of strings.
 * Returns true if the value matches ANY of the allowed types.
 * @param {*} v
 * @param {string|string[]} type
 * @returns {boolean}
 */
export function matchesAnyType(v, type) {
  if (Array.isArray(type)) return type.some((t) => matchesType(v, t));
  return matchesType(v, type);
}

/**
 * Human-readable rendering of a runtime value's type for the "got" column.
 * @param {*} v
 * @returns {string}
 */
export function describeType(v) {
  const t = jsonTypeOf(v);
  if (t === "integer") return "number (integer)";
  return t;
}
