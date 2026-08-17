// validate.js — hand-rolled JSON Schema draft-07 SUBSET validator. No deps.
//
// Supported keywords:
//   type (string or array), required, properties, additionalProperties
//   (boolean or schema), enum, const, items (single schema — tuple form of an
//   array of schemas is also supported positionally), minItems, maxItems,
//   uniqueItems, minimum, maximum, exclusiveMinimum, exclusiveMaximum,
//   multipleOf, minLength, maxLength, pattern, format (ANNOTATE ONLY — never
//   fails validation), anyOf, oneOf, allOf, not.
//
// Deliberately NOT supported (documented as limitations): $ref, definitions,
// dependencies, patternProperties, propertyNames, if/then/else, contains.
// Encountering $ref is surfaced as an "unsupported" annotation, not a pass.
//
// The validator produces a flat list of findings. Each finding is:
//   { path, keyword, status, expected, got, message }
// where status ∈ correct | wrong-type | missing | extra | bad-enum |
//                out-of-range | too-short | too-long | pattern | format |
//                unsupported | schema-error
//
// path is a JSON-Pointer-ish dotted/indexed string (e.g. "user.tags[0]").

import { matchesType, matchesAnyType, describeType, jsonTypeOf } from "./jsonType.js";

/** @typedef {"correct"|"wrong-type"|"missing"|"extra"|"bad-enum"|"out-of-range"|"too-short"|"too-long"|"pattern"|"format"|"unsupported"|"schema-error"} Status */

const RANGE_STATUS = "out-of-range";

function makeFinding(path, keyword, status, expected, got, message) {
  return { path, keyword, status, expected, got, message };
}

function joinPath(base, key) {
  if (base === "") return String(key);
  return `${base}.${key}`;
}

function indexPath(base, i) {
  return `${base}[${i}]`;
}

// A "format" annotation is informational. We recognise a handful of common
// draft-07 formats and (optionally) note whether the value looks plausible,
// but we NEVER mark the value invalid on format grounds alone.
const FORMAT_CHECKERS = {
  "date-time": (s) => !Number.isNaN(Date.parse(s)),
  date: (s) => /^\d{4}-\d{2}-\d{2}$/.test(s),
  time: (s) => /^\d{2}:\d{2}:\d{2}/.test(s),
  email: (s) => /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(s),
  "idn-email": (s) => /^[^@\s]+@[^@\s]+$/.test(s),
  hostname: (s) => /^[a-zA-Z0-9.-]+$/.test(s),
  ipv4: (s) => /^(\d{1,3}\.){3}\d{1,3}$/.test(s),
  ipv6: (s) => /:/.test(s) && /^[0-9a-fA-F:.]+$/.test(s),
  uri: (s) => /^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(s),
  "uri-reference": () => true,
  uuid: (s) => /^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$/.test(s),
  regex: (s) => {
    try {
      // eslint-disable-next-line no-new
      new RegExp(s);
      return true;
    } catch {
      return false;
    }
  },
};

// Deep structural equality for enum/const/uniqueItems. Handles nested
// objects/arrays; key order does not matter for objects.
export function deepEqual(a, b) {
  if (a === b) return true;
  if (typeof a !== typeof b) return false;
  if (a === null || b === null) return a === b;
  if (Array.isArray(a) || Array.isArray(b)) {
    if (!Array.isArray(a) || !Array.isArray(b)) return false;
    if (a.length !== b.length) return false;
    for (let i = 0; i < a.length; i++) if (!deepEqual(a[i], b[i])) return false;
    return true;
  }
  if (typeof a === "object") {
    const ak = Object.keys(a);
    const bk = Object.keys(b);
    if (ak.length !== bk.length) return false;
    for (const k of ak) {
      if (!Object.prototype.hasOwnProperty.call(b, k)) return false;
      if (!deepEqual(a[k], b[k])) return false;
    }
    return true;
  }
  // Numbers: NaN !== NaN handled by the === above returning false already.
  return false;
}

function isPlainObject(v) {
  return v !== null && typeof v === "object" && !Array.isArray(v);
}

/**
 * Validate `data` against `schema`, appending findings to `out`.
 * Returns true if the subtree is valid (no error-status findings added here or
 * below). "correct" findings are informational and do not count as errors.
 */
function validateNode(schema, data, path, out, ctx) {
  if (schema === true) return true;
  if (schema === false) {
    out.push(makeFinding(path, "false", "schema-error", "nothing allowed", describeType(data), "Schema is `false`: no value is valid here."));
    return false;
  }
  if (!isPlainObject(schema)) {
    out.push(makeFinding(path, "schema", "schema-error", "object", describeType(schema), "Schema node is not an object."));
    return false;
  }

  // Unsupported keywords we want to be honest about.
  if ("$ref" in schema) {
    out.push(makeFinding(path, "$ref", "unsupported", "resolved reference", schema.$ref, "$ref is not resolved by this validator; the referenced constraints were skipped."));
  }
  for (const kw of ["if", "then", "else", "patternProperties", "dependencies", "propertyNames", "contains"]) {
    if (kw in schema) {
      out.push(makeFinding(path, kw, "unsupported", "applied constraint", "skipped", `The \`${kw}\` keyword is not supported and was skipped.`));
    }
  }

  let ok = true;

  // ---- type ----
  if ("type" in schema) {
    if (!matchesAnyType(data, schema.type)) {
      const expected = Array.isArray(schema.type) ? schema.type.join(" | ") : schema.type;
      out.push(makeFinding(path, "type", "wrong-type", expected, describeType(data), `Expected type ${expected}, got ${describeType(data)}.`));
      ok = false;
      // Type is wrong — skip type-specific keyword checks to avoid noise,
      // but still run enum/const/anyOf below since those are type-agnostic.
    }
  }

  // ---- const ----
  if ("const" in schema) {
    if (!deepEqual(data, schema.const)) {
      out.push(makeFinding(path, "const", "bad-enum", schema.const, data, `Value must equal the constant ${jsonPreview(schema.const)}.`));
      ok = false;
    }
  }

  // ---- enum ----
  if (Array.isArray(schema.enum)) {
    const hit = schema.enum.some((e) => deepEqual(e, data));
    if (!hit) {
      out.push(makeFinding(path, "enum", "bad-enum", schema.enum, data, `Value ${jsonPreview(data)} is not one of the allowed values: ${schema.enum.map(jsonPreview).join(", ")}.`));
      ok = false;
    }
  }

  const dtype = jsonTypeOf(data);
  const typeMatched = !("type" in schema) || matchesAnyType(data, schema.type);

  // ---- string constraints ----
  if (typeof data === "string" && (typeMatched || !("type" in schema))) {
    if (typeof schema.minLength === "number" && [...data].length < schema.minLength) {
      out.push(makeFinding(path, "minLength", "too-short", `≥ ${schema.minLength} chars`, `${[...data].length} chars`, `String is shorter than minLength ${schema.minLength}.`));
      ok = false;
    }
    if (typeof schema.maxLength === "number" && [...data].length > schema.maxLength) {
      out.push(makeFinding(path, "maxLength", "too-long", `≤ ${schema.maxLength} chars`, `${[...data].length} chars`, `String is longer than maxLength ${schema.maxLength}.`));
      ok = false;
    }
    if (typeof schema.pattern === "string") {
      let re = null;
      try {
        re = new RegExp(schema.pattern);
      } catch {
        out.push(makeFinding(path, "pattern", "schema-error", "valid regex", schema.pattern, "The `pattern` in the schema is not a valid regular expression."));
      }
      if (re && !re.test(data)) {
        out.push(makeFinding(path, "pattern", "pattern", `match /${schema.pattern}/`, data, `String does not match pattern /${schema.pattern}/.`));
        ok = false;
      }
    }
    if (typeof schema.format === "string") {
      const checker = FORMAT_CHECKERS[schema.format];
      if (checker && !checker(data)) {
        out.push(makeFinding(path, "format", "format", `format: ${schema.format}`, data, `Value does not look like a valid ${schema.format} (format is annotation-only; not counted as an error).`));
      }
    }
  }

  // ---- numeric constraints ----
  if (typeof data === "number" && Number.isFinite(data)) {
    if (typeof schema.minimum === "number" && data < schema.minimum) {
      out.push(makeFinding(path, "minimum", RANGE_STATUS, `≥ ${schema.minimum}`, data, `Value ${data} is below minimum ${schema.minimum}.`));
      ok = false;
    }
    if (typeof schema.maximum === "number" && data > schema.maximum) {
      out.push(makeFinding(path, "maximum", RANGE_STATUS, `≤ ${schema.maximum}`, data, `Value ${data} is above maximum ${schema.maximum}.`));
      ok = false;
    }
    if (typeof schema.exclusiveMinimum === "number" && data <= schema.exclusiveMinimum) {
      out.push(makeFinding(path, "exclusiveMinimum", RANGE_STATUS, `> ${schema.exclusiveMinimum}`, data, `Value ${data} must be greater than ${schema.exclusiveMinimum}.`));
      ok = false;
    }
    if (typeof schema.exclusiveMaximum === "number" && data >= schema.exclusiveMaximum) {
      out.push(makeFinding(path, "exclusiveMaximum", RANGE_STATUS, `< ${schema.exclusiveMaximum}`, data, `Value ${data} must be less than ${schema.exclusiveMaximum}.`));
      ok = false;
    }
    if (typeof schema.multipleOf === "number" && schema.multipleOf > 0) {
      const q = data / schema.multipleOf;
      if (Math.abs(q - Math.round(q)) > 1e-9) {
        out.push(makeFinding(path, "multipleOf", RANGE_STATUS, `multiple of ${schema.multipleOf}`, data, `Value ${data} is not a multiple of ${schema.multipleOf}.`));
        ok = false;
      }
    }
  }

  // ---- array constraints ----
  if (Array.isArray(data)) {
    if (typeof schema.minItems === "number" && data.length < schema.minItems) {
      out.push(makeFinding(path, "minItems", "too-short", `≥ ${schema.minItems} items`, `${data.length} items`, `Array has fewer than minItems ${schema.minItems}.`));
      ok = false;
    }
    if (typeof schema.maxItems === "number" && data.length > schema.maxItems) {
      out.push(makeFinding(path, "maxItems", "too-long", `≤ ${schema.maxItems} items`, `${data.length} items`, `Array has more than maxItems ${schema.maxItems}.`));
      ok = false;
    }
    if (schema.uniqueItems === true) {
      for (let i = 0; i < data.length; i++) {
        for (let j = i + 1; j < data.length; j++) {
          if (deepEqual(data[i], data[j])) {
            out.push(makeFinding(indexPath(path, j), "uniqueItems", "bad-enum", "unique items", data[j], `Duplicate array item (also at index ${i}); uniqueItems is true.`));
            ok = false;
            break;
          }
        }
      }
    }
    // items: single schema applies to every element; array-of-schemas is
    // positional (tuple) validation.
    if (Array.isArray(schema.items)) {
      for (let i = 0; i < data.length; i++) {
        if (i < schema.items.length) {
          if (!validateNode(schema.items[i], data[i], indexPath(path, i), out, ctx)) ok = false;
        } else if (schema.additionalItems === false) {
          out.push(makeFinding(indexPath(path, i), "additionalItems", "extra", "no extra tuple items", data[i], "Tuple has more items than the schema allows (additionalItems is false)."));
          ok = false;
        } else if (isPlainObject(schema.additionalItems)) {
          if (!validateNode(schema.additionalItems, data[i], indexPath(path, i), out, ctx)) ok = false;
        }
      }
    } else if (schema.items !== undefined) {
      for (let i = 0; i < data.length; i++) {
        if (!validateNode(schema.items, data[i], indexPath(path, i), out, ctx)) ok = false;
      }
    }
  }

  // ---- object constraints ----
  if (isPlainObject(data)) {
    const props = isPlainObject(schema.properties) ? schema.properties : {};
    // required
    if (Array.isArray(schema.required)) {
      for (const key of schema.required) {
        if (!Object.prototype.hasOwnProperty.call(data, key)) {
          const sub = props[key];
          const exp = sub && sub.type ? (Array.isArray(sub.type) ? sub.type.join(" | ") : sub.type) : "present";
          out.push(makeFinding(joinPath(path, key), "required", "missing", exp, "(absent)", `Required property "${key}" is missing.`));
          ok = false;
        }
      }
    }
    // known properties
    for (const key of Object.keys(props)) {
      if (Object.prototype.hasOwnProperty.call(data, key)) {
        if (!validateNode(props[key], data[key], joinPath(path, key), out, ctx)) ok = false;
      }
    }
    // additionalProperties
    const extraKeys = Object.keys(data).filter((k) => !Object.prototype.hasOwnProperty.call(props, k));
    if (schema.additionalProperties === false) {
      for (const key of extraKeys) {
        out.push(makeFinding(joinPath(path, key), "additionalProperties", "extra", "not present", data[key], `Property "${key}" is not defined in the schema and additionalProperties is false.`));
        ok = false;
      }
    } else if (isPlainObject(schema.additionalProperties)) {
      for (const key of extraKeys) {
        if (!validateNode(schema.additionalProperties, data[key], joinPath(path, key), out, ctx)) ok = false;
      }
    }
    if (typeof schema.minProperties === "number" && Object.keys(data).length < schema.minProperties) {
      out.push(makeFinding(path, "minProperties", "too-short", `≥ ${schema.minProperties} props`, `${Object.keys(data).length} props`, `Object has fewer than minProperties ${schema.minProperties}.`));
      ok = false;
    }
    if (typeof schema.maxProperties === "number" && Object.keys(data).length > schema.maxProperties) {
      out.push(makeFinding(path, "maxProperties", "too-long", `≤ ${schema.maxProperties} props`, `${Object.keys(data).length} props`, `Object has more than maxProperties ${schema.maxProperties}.`));
      ok = false;
    }
  }

  // ---- allOf ----
  if (Array.isArray(schema.allOf)) {
    for (const sub of schema.allOf) {
      if (!validateNode(sub, data, path, out, ctx)) ok = false;
    }
  }

  // ---- anyOf ----
  if (Array.isArray(schema.anyOf)) {
    let matched = false;
    for (const sub of schema.anyOf) {
      const scratch = [];
      if (validateNode(sub, data, path, scratch, { ...ctx })) {
        matched = true;
        break;
      }
    }
    if (!matched) {
      out.push(makeFinding(path, "anyOf", "wrong-type", `one of ${schema.anyOf.length} anyOf branches`, describeType(data), `Value matches none of the ${schema.anyOf.length} anyOf sub-schemas.`));
      ok = false;
    }
  }

  // ---- oneOf ----
  if (Array.isArray(schema.oneOf)) {
    let matches = 0;
    for (const sub of schema.oneOf) {
      const scratch = [];
      if (validateNode(sub, data, path, scratch, { ...ctx })) matches++;
    }
    if (matches !== 1) {
      out.push(makeFinding(path, "oneOf", "wrong-type", "exactly one oneOf branch", `${matches} branches matched`, `Value must match exactly one of ${schema.oneOf.length} oneOf sub-schemas, but matched ${matches}.`));
      ok = false;
    }
  }

  // ---- not ----
  if (schema.not !== undefined) {
    const scratch = [];
    if (validateNode(schema.not, data, path, scratch, { ...ctx })) {
      out.push(makeFinding(path, "not", "bad-enum", "must NOT match sub-schema", data, "Value matches a `not` sub-schema it should have failed."));
      ok = false;
    }
  }

  return ok;
}

function jsonPreview(v) {
  try {
    const s = JSON.stringify(v);
    return s.length > 60 ? s.slice(0, 57) + "…" : s;
  } catch {
    return String(v);
  }
}

/**
 * Validate a value against a JSON Schema (draft-07 subset).
 * @param {object|boolean} schema
 * @param {*} data
 * @returns {{ valid: boolean, findings: Array, errors: Array }}
 *   findings: all findings (including informational). errors: findings whose
 *   status is a hard failure (excludes "correct", "format", "unsupported").
 */
export function validate(schema, data) {
  const out = [];
  validateNode(schema, data, "", out, {});
  const softStatuses = new Set(["correct", "format", "unsupported"]);
  const errors = out.filter((f) => !softStatuses.has(f.status));
  return { valid: errors.length === 0, findings: out, errors };
}

export { jsonPreview };
