// lint.js — the orchestrator. Given raw schema text + raw response text, run the
// whole pipeline and return one structured result. No DOM, no deps.

import { extractToolSchema, detectSchemaFormat } from "./schemaFormat.js";
import { extractCall, detectResponseFormat } from "./extractCall.js";
import { validate } from "./validate.js";
import { autoCorrect } from "./correct.js";
import { buildHints } from "./hints.js";

/**
 * Parse JSON, returning a structured error instead of throwing.
 * @param {string} text
 * @returns {{ ok: boolean, value: *, error: string|null }}
 */
export function safeParseJSON(text) {
  if (typeof text !== "string" || text.trim() === "") {
    return { ok: false, value: undefined, error: "empty input" };
  }
  try {
    return { ok: true, value: JSON.parse(text), error: null };
  } catch (e) {
    return { ok: false, value: undefined, error: e.message };
  }
}

/**
 * Full lint pass.
 * @param {object} opts
 * @param {string} opts.schemaText     raw tool-definition JSON
 * @param {string} opts.responseText   raw model-response JSON (body or fragment)
 * @param {string} [opts.schemaFormat] "auto"|claude|openai|gemini|raw
 * @param {string} [opts.responseFormat] "auto"|claude|openai|gemini
 * @returns {object} result — see fields below.
 */
export function lint({ schemaText, responseText, schemaFormat = "auto", responseFormat = "auto" }) {
  const result = {
    ok: false,
    schemaParse: null,
    responseParse: null,
    schemaFormat: null,
    responseFormat: null,
    toolName: null,
    calledName: null,
    schema: null,
    args: undefined,
    valid: false,
    findings: [],
    errors: [],
    hints: [],
    corrected: undefined,
    changes: [],
    warnings: [],
    fatal: null,
  };

  const sp = safeParseJSON(schemaText);
  result.schemaParse = sp;
  if (!sp.ok) {
    result.fatal = sp.error === "empty input" ? "Paste a tool schema on the left." : `Tool schema is not valid JSON: ${sp.error}`;
    return result;
  }

  const rp = safeParseJSON(responseText);
  result.responseParse = rp;
  if (!rp.ok) {
    result.fatal = rp.error === "empty input" ? "Paste a model response on the right." : `Model response is not valid JSON: ${rp.error}`;
    return result;
  }

  const extractedSchema = extractToolSchema(sp.value, schemaFormat);
  result.schemaFormat = extractedSchema.format;
  result.toolName = extractedSchema.name;
  result.schema = extractedSchema.schema;
  if (extractedSchema.note) result.warnings.push(extractedSchema.note);

  if (!extractedSchema.schema) {
    result.fatal = "Could not find a parameters / input_schema object in the tool definition. Use the format override if auto-detect guessed wrong.";
    return result;
  }

  const call = extractCall(rp.value, responseFormat);
  result.responseFormat = call.format;
  result.calledName = call.name;
  result.args = call.args;
  if (call.warnings) result.warnings.push(...call.warnings);

  if (call.error) {
    result.fatal = call.error;
    // Still surface name-mismatch info if we at least have a name.
    if (call.name) {
      result.hints = buildHints({ format: call.format, findings: [], schemaName: extractedSchema.name, calledName: call.name, warnings: result.warnings });
    }
    return result;
  }

  const v = validate(extractedSchema.schema, call.args);
  result.valid = v.valid;
  result.findings = v.findings;
  result.errors = v.errors;

  const nameOk = !(extractedSchema.name && call.name && extractedSchema.name !== call.name);
  result.valid = v.valid && nameOk;

  const cor = autoCorrect(extractedSchema.schema, call.args);
  result.corrected = cor.corrected;
  result.changes = cor.changes;

  result.hints = buildHints({
    format: call.format,
    findings: v.findings,
    schemaName: extractedSchema.name,
    calledName: call.name,
    warnings: result.warnings,
  });

  result.ok = true;
  return result;
}

export { detectSchemaFormat, detectResponseFormat };
