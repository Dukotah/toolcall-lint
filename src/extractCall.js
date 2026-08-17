// extractCall.js — pull the tool-call NAME + ARGUMENTS out of a model response.
// No DOM, no deps. Operates on already-parsed JSON.
//
// Handles both a full API response body AND a bare tool-call fragment, for each
// provider:
//
//   Claude:  response.content[] where type === "tool_use" → { name, input }
//            fragment: { type:"tool_use", name, input }
//   OpenAI:  response.choices[].message.tool_calls[] →
//              { function: { name, arguments: "<JSON STRING>" } }   (must JSON.parse)
//            legacy: message.function_call: { name, arguments:"<JSON STRING>" }
//            fragment: a single tool_call object, or { name, arguments }
//   Gemini:  response.candidates[].content.parts[] where part.functionCall →
//              { name, args }
//            fragment: { functionCall: { name, args } } or { name, args }
//
// Returns { format, name, args, warnings, error } where args is the PARSED
// arguments object (OpenAI strings are parsed here and a warning is attached).

/** @typedef {"claude"|"openai"|"gemini"|"unknown"} ResponseFormat */

function isObj(v) {
  return v !== null && typeof v === "object" && !Array.isArray(v);
}

/**
 * @param {*} body parsed response JSON (full body or fragment)
 * @returns {ResponseFormat}
 */
export function detectResponseFormat(body) {
  if (!isObj(body)) return "unknown";
  // Full-body signatures.
  if (Array.isArray(body.content) && body.content.some((c) => isObj(c) && c.type === "tool_use")) return "claude";
  if (Array.isArray(body.choices)) return "openai";
  if (Array.isArray(body.candidates)) return "gemini";
  if (Array.isArray(body.tool_calls)) return "openai";
  if (isObj(body.function_call)) return "openai";
  // Fragment signatures.
  if (body.type === "tool_use") return "claude";
  if (isObj(body.functionCall)) return "gemini";
  if (isObj(body.function) && ("arguments" in body.function || "name" in body.function)) return "openai";
  if ("args" in body && !("arguments" in body)) return "gemini";
  if ("input" in body && !("arguments" in body) && !("args" in body)) return "claude";
  if ("arguments" in body) return "openai";
  return "unknown";
}

/**
 * @param {*} body   parsed response JSON
 * @param {ResponseFormat|"auto"} [format]
 * @returns {{ format: ResponseFormat, name: string|null, args: *, argsRaw: *, warnings: string[], error: string|null }}
 */
export function extractCall(body, format) {
  const warnings = [];
  const fmt = format && format !== "auto" ? format : detectResponseFormat(body);

  if (fmt === "claude") return extractClaude(body, warnings);
  if (fmt === "openai") return extractOpenAI(body, warnings);
  if (fmt === "gemini") return extractGemini(body, warnings);

  return { format: "unknown", name: null, args: undefined, argsRaw: undefined, warnings, error: "Could not detect a Claude / OpenAI / Gemini tool call in this response." };
}

function extractClaude(body, warnings) {
  let block = null;
  if (Array.isArray(body.content)) {
    const uses = body.content.filter((c) => isObj(c) && c.type === "tool_use");
    if (uses.length > 1) warnings.push(`Response contains ${uses.length} tool_use blocks; validating the first ("${uses[0].name}").`);
    block = uses[0] || null;
  } else if (body.type === "tool_use" || "input" in body) {
    block = body;
  }
  if (!block) return { format: "claude", name: null, args: undefined, argsRaw: undefined, warnings, error: "No content block with type \"tool_use\" was found." };
  return { format: "claude", name: strOrNull(block.name), args: block.input, argsRaw: block.input, warnings, error: null };
}

function extractOpenAI(body, warnings) {
  let call = null;
  let legacy = false;
  if (Array.isArray(body.choices)) {
    for (const ch of body.choices) {
      const msg = isObj(ch) ? ch.message : null;
      if (msg && Array.isArray(msg.tool_calls) && msg.tool_calls.length) {
        if (msg.tool_calls.length > 1) warnings.push(`Message has ${msg.tool_calls.length} tool_calls; validating the first.`);
        call = msg.tool_calls[0];
        break;
      }
      if (msg && isObj(msg.function_call)) {
        call = { function: msg.function_call };
        legacy = true;
        break;
      }
    }
  } else if (Array.isArray(body.tool_calls)) {
    call = body.tool_calls[0];
  } else if (isObj(body.function_call)) {
    call = { function: body.function_call };
    legacy = true;
  } else if (isObj(body.function)) {
    call = body;
  } else if ("arguments" in body || "name" in body) {
    call = { function: body };
  }

  if (!call) return { format: "openai", name: null, args: undefined, argsRaw: undefined, warnings, error: "No tool_calls / function_call found in the OpenAI response." };

  const fn = isObj(call.function) ? call.function : call;
  const name = strOrNull(fn.name);
  const rawArgs = fn.arguments;

  // OpenAI's canonical quirk: arguments is a STRINGIFIED JSON blob.
  if (typeof rawArgs === "string") {
    warnings.push(legacy
      ? "Legacy function_call.arguments is a JSON string — it was JSON.parse'd before validating."
      : "OpenAI returns tool_calls[].function.arguments as a JSON STRING — it was JSON.parse'd before validating. Remember to parse it in your own code.");
    let parsed;
    try {
      parsed = JSON.parse(rawArgs);
    } catch (e) {
      return { format: "openai", name, args: undefined, argsRaw: rawArgs, warnings, error: `arguments is a string but not valid JSON: ${e.message}` };
    }
    return { format: "openai", name, args: parsed, argsRaw: rawArgs, warnings, error: null };
  }
  if (rawArgs === undefined && isObj(fn.parameters)) {
    // some SDKs echo parameters — tolerate it
    return { format: "openai", name, args: fn.parameters, argsRaw: fn.parameters, warnings, error: null };
  }
  // Already an object (some SDKs pre-parse). Accept but note it.
  if (isObj(rawArgs)) {
    warnings.push("arguments was already an object (some SDKs pre-parse it). The real OpenAI wire format is a string.");
  }
  return { format: "openai", name, args: rawArgs, argsRaw: rawArgs, warnings, error: null };
}

function extractGemini(body, warnings) {
  let fc = null;
  if (Array.isArray(body.candidates)) {
    outer: for (const cand of body.candidates) {
      const parts = isObj(cand) && isObj(cand.content) ? cand.content.parts : null;
      if (Array.isArray(parts)) {
        const calls = parts.filter((p) => isObj(p) && isObj(p.functionCall));
        if (calls.length) {
          if (calls.length > 1) warnings.push(`Candidate has ${calls.length} functionCall parts; validating the first.`);
          fc = calls[0].functionCall;
          break outer;
        }
      }
    }
  } else if (isObj(body.functionCall)) {
    fc = body.functionCall;
  } else if ("args" in body) {
    fc = body;
  }
  if (!fc) return { format: "gemini", name: null, args: undefined, argsRaw: undefined, warnings, error: "No part with a functionCall was found in the Gemini response." };
  return { format: "gemini", name: strOrNull(fc.name), args: fc.args, argsRaw: fc.args, warnings, error: null };
}

function strOrNull(v) {
  return typeof v === "string" ? v : null;
}
