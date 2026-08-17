// schemaFormat.js — normalize a provider tool DEFINITION into a common shape.
// No DOM, no deps. Pure functions over already-parsed JSON.
//
// The three providers wrap the same JSON-Schema parameters object differently:
//
//   Claude:  { name, description, input_schema: { type:"object", properties } }
//   OpenAI (tools):    { type:"function", function:{ name, description, parameters } }
//   OpenAI (functions, legacy): { name, description, parameters }
//   Gemini:  { name, description, parameters }  (a functionDeclaration)
//            often wrapped: { functionDeclarations:[ ... ] }
//
// We also accept a bare JSON Schema (an object with "properties" or "type")
// as a fallback so the tool is useful even when someone pastes just the schema.

/** @typedef {"claude"|"openai"|"gemini"|"raw"|"unknown"} SchemaFormat */

function isObj(v) {
  return v !== null && typeof v === "object" && !Array.isArray(v);
}

/**
 * Detect the provider format of a tool-definition object.
 * @param {*} def
 * @returns {SchemaFormat}
 */
export function detectSchemaFormat(def) {
  if (!isObj(def)) return "unknown";
  if (isObj(def.input_schema)) return "claude";
  if (def.type === "function" && isObj(def.function)) return "openai";
  if (Array.isArray(def.functionDeclarations)) return "gemini";
  if (Array.isArray(def.tools)) {
    // A tools array wrapper — inspect the first entry.
    const first = def.tools[0];
    return detectSchemaFormat(first);
  }
  // Both OpenAI-legacy and Gemini use { name, parameters }. We cannot tell them
  // apart structurally, so we call it "openai" (the more common paste) but the
  // extracted schema is identical either way.
  if ("parameters" in def && isObj(def.parameters)) return "openai";
  if ("input_schema" in def) return "claude";
  if ("properties" in def || "type" in def || "$ref" in def) return "raw";
  return "unknown";
}

/**
 * Extract the common { name, description, schema } from a tool definition.
 * @param {*} def   already-parsed JSON
 * @param {SchemaFormat} [format]  optional manual override
 * @returns {{ format: SchemaFormat, name: string|null, description: string|null, schema: object|null, note: string|null }}
 */
export function extractToolSchema(def, format) {
  const fmt = format && format !== "auto" ? format : detectSchemaFormat(def);
  let note = null;

  switch (fmt) {
    case "claude": {
      const d = unwrapToolsArray(def, "claude");
      return {
        format: "claude",
        name: strOrNull(d.name),
        description: strOrNull(d.description),
        schema: isObj(d.input_schema) ? d.input_schema : null,
        note,
      };
    }
    case "openai": {
      let d = unwrapToolsArray(def, "openai");
      if (d.type === "function" && isObj(d.function)) d = d.function;
      return {
        format: "openai",
        name: strOrNull(d.name),
        description: strOrNull(d.description),
        schema: isObj(d.parameters) ? d.parameters : null,
        note,
      };
    }
    case "gemini": {
      let d = def;
      if (Array.isArray(def.functionDeclarations)) {
        d = def.functionDeclarations[0] || {};
        if (def.functionDeclarations.length > 1) {
          note = `This has ${def.functionDeclarations.length} functionDeclarations; validating against the first ("${d.name}").`;
        }
      }
      return {
        format: "gemini",
        name: strOrNull(d.name),
        description: strOrNull(d.description),
        schema: isObj(d.parameters) ? d.parameters : null,
        note,
      };
    }
    case "raw":
      return {
        format: "raw",
        name: strOrNull(def && def.name),
        description: null,
        schema: isObj(def) ? def : null,
        note: "Treated as a bare JSON Schema (no provider wrapper detected).",
      };
    default:
      return { format: "unknown", name: null, description: null, schema: null, note: "Could not detect a Claude / OpenAI / Gemini tool definition." };
  }
}

function unwrapToolsArray(def, expect) {
  if (Array.isArray(def.tools) && def.tools.length) {
    const match = def.tools.find((t) => detectSchemaFormat(t) === expect) || def.tools[0];
    return match;
  }
  return def;
}

function strOrNull(v) {
  return typeof v === "string" ? v : null;
}
