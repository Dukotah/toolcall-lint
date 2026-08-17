// hints.js — turn validation findings + provider format into plain-English,
// LLM-aware guidance. No DOM, no deps.
//
// Each hint is { severity: "error"|"warn"|"info", text }. Hints are DERIVED
// from findings so they never contradict the table.

function isObj(v) {
  return v !== null && typeof v === "object" && !Array.isArray(v);
}

/**
 * @param {object} params
 * @param {string} params.format        response format: claude|openai|gemini|unknown
 * @param {Array}  params.findings      from validate()
 * @param {string|null} params.schemaName  tool name from the schema
 * @param {string|null} params.calledName  tool name the model used
 * @param {string[]} [params.warnings]  extractor warnings (e.g. stringified args)
 * @returns {Array<{severity:string,text:string}>}
 */
export function buildHints({ format, findings, schemaName, calledName, warnings = [] }) {
  const hints = [];

  // Name mismatch is a top-level correctness problem worth calling out loudly.
  if (schemaName && calledName && schemaName !== calledName) {
    hints.push({
      severity: "error",
      text: `The model called a tool named "${calledName}" but your schema defines "${schemaName}". A dispatcher keyed on the name will not fire. Check that you registered the exact tool the model was told about.`,
    });
  }

  // Extractor warnings (stringified arguments, multiple calls) become info hints.
  for (const w of warnings) {
    hints.push({ severity: "info", text: w });
  }

  const byStatus = groupBy(findings, (f) => f.status);

  if ((byStatus["extra"] || []).length) {
    const keys = byStatus["extra"].map((f) => leaf(f.path)).slice(0, 6);
    hints.push({
      severity: "warn",
      text: `The model added ${byStatus["extra"].length} field(s) not in your schema (${keys.join(", ")}). This is usually hallucination. Set "additionalProperties": false and tighten the field descriptions so the model stops inventing arguments.`,
    });
  }

  if ((byStatus["missing"] || []).length) {
    const keys = byStatus["missing"].map((f) => leaf(f.path)).slice(0, 6);
    hints.push({
      severity: "error",
      text: `Required field(s) missing: ${keys.join(", ")}. If these are genuinely optional, remove them from "required". Otherwise make the description spell out that the field is mandatory and give an example value.`,
    });
  }

  if ((byStatus["wrong-type"] || []).length) {
    const f = byStatus["wrong-type"][0];
    hints.push({
      severity: "error",
      text: `Type mismatch at ${f.path || "root"}: expected ${f.expected}, got ${f.got}. Models often send numbers or booleans as strings. If you are on OpenAI, remember arguments arrives as a JSON string — after JSON.parse the values keep their JSON types, so a quoted "42" really is a string the model produced.`,
    });
  }

  if ((byStatus["bad-enum"] || []).length) {
    const f = byStatus["bad-enum"].find((x) => x.keyword === "enum") || byStatus["bad-enum"][0];
    hints.push({
      severity: "error",
      text: `Enum violation at ${f.path || "root"}. List the allowed values verbatim in the field description; models pick valid enum members far more reliably when the exact strings appear in the prompt, not only in the schema.`,
    });
  }

  if ((byStatus["out-of-range"] || []).length) {
    const f = byStatus["out-of-range"][0];
    hints.push({
      severity: "warn",
      text: `Numeric bound violated at ${f.path || "root"} (${f.expected}). State the range in the description, e.g. "an integer from 1 to 5", so the model does not guess.`,
    });
  }

  if ((byStatus["pattern"] || []).length) {
    const f = byStatus["pattern"][0];
    hints.push({
      severity: "warn",
      text: `A value at ${f.path || "root"} failed its regex pattern. Regex constraints are invisible to the model unless you describe them — add a plain-English format and an example to the field description.`,
    });
  }

  if ((byStatus["too-short"] || []).concat(byStatus["too-long"] || []).length) {
    hints.push({
      severity: "warn",
      text: `A length / item-count bound was violated. minLength/maxLength/minItems/maxItems are not enforced by the model at generation time — describe the expected size explicitly.`,
    });
  }

  // Format-specific reminders even when everything validated.
  if (format === "openai" && !warnings.some((w) => /JSON string/i.test(w))) {
    // nothing; the warning already covers the string case when present
  }

  const unsupported = findings.filter((f) => f.status === "unsupported");
  if (unsupported.length) {
    const kws = [...new Set(unsupported.map((f) => f.keyword))];
    hints.push({
      severity: "info",
      text: `Your schema uses keyword(s) this validator does not resolve: ${kws.join(", ")}. Those constraints were skipped, so treat a PASS as "valid apart from ${kws.join(", ")}".`,
    });
  }

  return hints;
}

/**
 * Provider cheatsheet data (schema-format comparison), consumed by the DOM.
 * Kept here so it is testable and DOM-free.
 */
export const providerCheatsheet = [
  {
    provider: "Claude (Anthropic)",
    definitionKey: "input_schema",
    definitionShape: `{ "name": ..., "description": ..., "input_schema": { "type": "object", "properties": {...}, "required": [...] } }`,
    callShape: `content[] item with { "type": "tool_use", "id", "name", "input": {...} }`,
    argsType: "object (already parsed — `input`)",
    parseNote: "No JSON.parse needed; `input` is a real object.",
  },
  {
    provider: "OpenAI",
    definitionKey: "function.parameters",
    definitionShape: `{ "type": "function", "function": { "name": ..., "description": ..., "parameters": { "type": "object", "properties": {...} } } }`,
    callShape: `choices[].message.tool_calls[] with { "id", "type":"function", "function": { "name", "arguments" } }`,
    argsType: "STRING (`arguments` is stringified JSON)",
    parseNote: "You MUST JSON.parse(function.arguments) before use.",
  },
  {
    provider: "Gemini (Google)",
    definitionKey: "parameters",
    definitionShape: `{ "name": ..., "description": ..., "parameters": { "type": "object", "properties": {...} } }  (a functionDeclaration)`,
    callShape: `candidates[].content.parts[] with { "functionCall": { "name", "args": {...} } }`,
    argsType: "object (already parsed — `args`)",
    parseNote: "No JSON.parse needed; `args` is a real object.",
  },
];

function groupBy(arr, fn) {
  const m = {};
  for (const x of arr) {
    const k = fn(x);
    (m[k] = m[k] || []).push(x);
  }
  return m;
}

function leaf(path) {
  if (!path) return "(root)";
  const m = path.match(/([^.\]]+)\]?$/);
  return m ? m[1] : path;
}
