// correct.js — produce an auto-corrected version of the arguments object.
// No DOM, no deps. Pure, non-mutating (returns a new value).
//
// Correction strategy (conservative — only "obvious" fixes):
//   - numeric string  → number   when schema type is number/integer
//   - integer float   → int      when type is integer and value is whole
//   - "true"/"false"  → boolean   when schema type is boolean
//   - number/bool     → string   when schema type is string
//   - drop extra keys  when additionalProperties === false
//   - fill missing required with the property's `default`, else a typed stub
//   - recurse into nested objects and array items
//
// It never invents enum values it can't derive and never "fixes" a value that
// is already valid. Returns { corrected, changes:[{path,action,from,to}] }.

import { matchesAnyType, jsonTypeOf } from "./jsonType.js";

function isObj(v) {
  return v !== null && typeof v === "object" && !Array.isArray(v);
}

function typedStub(schema) {
  if (!isObj(schema)) return null;
  if ("default" in schema) return schema.default;
  if (Array.isArray(schema.enum) && schema.enum.length) return schema.enum[0];
  if ("const" in schema) return schema.const;
  const t = Array.isArray(schema.type) ? schema.type[0] : schema.type;
  switch (t) {
    case "string":
      return "";
    case "number":
    case "integer":
      return 0;
    case "boolean":
      return false;
    case "array":
      return [];
    case "object": {
      const o = {};
      if (isObj(schema.properties) && Array.isArray(schema.required)) {
        for (const k of schema.required) o[k] = typedStub(schema.properties[k]);
      }
      return o;
    }
    case "null":
      return null;
    default:
      return null;
  }
}

function coerceScalar(value, schema, path, changes) {
  const type = schema && schema.type;

  // enum near-miss runs regardless of type: if the value's TYPE is fine but it
  // is only a case-variant of an allowed enum member, snap it.
  if (Array.isArray(schema && schema.enum) && typeof value === "string") {
    const exact = schema.enum.some((e) => e === value);
    if (!exact) {
      const hit = schema.enum.find((e) => typeof e === "string" && e.toLowerCase() === value.toLowerCase());
      if (hit && hit !== value) {
        changes.push({ path, action: "fix-enum-case", from: value, to: hit });
        value = hit;
      }
    }
  }

  if (type === undefined) return value;
  if (matchesAnyType(value, type)) return value;

  const wants = Array.isArray(type) ? type : [type];

  // numeric string → number/integer
  if (typeof value === "string" && (wants.includes("number") || wants.includes("integer"))) {
    const trimmed = value.trim();
    if (trimmed !== "" && !Number.isNaN(Number(trimmed))) {
      let n = Number(trimmed);
      if (wants.includes("integer") && !wants.includes("number") && !Number.isInteger(n)) {
        // don't fabricate an int from 1.5; leave it
        return value;
      }
      changes.push({ path, action: "coerce-string-to-number", from: value, to: n });
      return n;
    }
  }
  // "true"/"false" → boolean
  if (typeof value === "string" && wants.includes("boolean")) {
    const low = value.trim().toLowerCase();
    if (low === "true" || low === "false") {
      const b = low === "true";
      changes.push({ path, action: "coerce-string-to-boolean", from: value, to: b });
      return b;
    }
  }
  // float that is whole → integer (type integer only)
  if (typeof value === "number" && Number.isFinite(value) && wants.includes("integer") && !wants.includes("number") && Number.isInteger(value)) {
    return value; // already fine
  }
  // number/boolean → string
  if ((typeof value === "number" || typeof value === "boolean") && wants.includes("string")) {
    const s = String(value);
    changes.push({ path, action: "coerce-to-string", from: value, to: s });
    return s;
  }
  return value;
}

function correctNode(value, schema, path, changes) {
  if (!isObj(schema)) return value;

  if (isObj(value) && (isObj(schema.properties) || schema.additionalProperties === false || Array.isArray(schema.required))) {
    const props = isObj(schema.properties) ? schema.properties : {};
    const out = {};
    // keep + recurse known props
    for (const key of Object.keys(value)) {
      const childPath = path ? `${path}.${key}` : key;
      if (Object.prototype.hasOwnProperty.call(props, key)) {
        out[key] = correctNode(value[key], props[key], childPath, changes);
      } else if (schema.additionalProperties === false) {
        changes.push({ path: childPath, action: "drop-extra-property", from: value[key], to: undefined });
        // dropped
      } else if (isObj(schema.additionalProperties)) {
        out[key] = correctNode(value[key], schema.additionalProperties, childPath, changes);
      } else {
        out[key] = value[key];
      }
    }
    // fill missing required
    if (Array.isArray(schema.required)) {
      for (const key of schema.required) {
        if (!Object.prototype.hasOwnProperty.call(out, key)) {
          const stub = typedStub(props[key]);
          const childPath = path ? `${path}.${key}` : key;
          changes.push({ path: childPath, action: "fill-missing-required", from: undefined, to: stub });
          out[key] = stub;
        }
      }
    }
    return out;
  }

  if (Array.isArray(value) && schema.items !== undefined) {
    const itemSchema = Array.isArray(schema.items) ? null : schema.items;
    return value.map((el, i) => {
      const sub = itemSchema || (Array.isArray(schema.items) ? schema.items[i] : undefined);
      const childPath = `${path}[${i}]`;
      if (isObj(sub)) return correctNode(el, sub, childPath, changes);
      return el;
    });
  }

  return coerceScalar(value, schema, path, changes);
}

/**
 * @param {object} schema  common JSON Schema for the tool's parameters
 * @param {*} args         the (already-parsed) arguments object from the model
 * @returns {{ corrected: *, changes: Array<{path,action,from,to}> }}
 */
export function autoCorrect(schema, args) {
  const changes = [];
  if (!isObj(schema)) return { corrected: args, changes };
  const corrected = correctNode(args, schema, "", changes);
  return { corrected, changes };
}
