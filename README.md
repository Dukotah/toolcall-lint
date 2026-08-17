# ToolCallLint

[![CI](https://github.com/Dukotah/toolcall-lint/actions/workflows/ci.yml/badge.svg)](https://github.com/Dukotah/toolcall-lint/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](LICENSE)

**Paste your tool schema and an LLM's tool-call response, and instantly see whether it validates, which fields are wrong or missing, and what a corrected response looks like — for Claude, OpenAI, and Gemini formats.**

**Live demo → https://dukotah.github.io/toolcall-lint/**

When a model returns a tool call that your code chokes on, the failure is usually silent and provider-shaped: OpenAI hands you `arguments` as a *stringified* JSON blob, the model hallucinates a field that isn't in your schema, or it picks an enum value you never offered. ToolCallLint pins down exactly which field is wrong and why — no API key, no server, nothing leaves your browser.

---

## Features

- **Two panes:** paste a tool *definition* on the left and a model *response* on the right.
- **Three providers, auto-detected** (with a manual override):
  - **Claude** — `input_schema` + `content[].type === "tool_use"`.
  - **OpenAI** — `function.parameters` + `choices[].message.tool_calls[]`, including the classic **stringified `arguments`** that must be `JSON.parse`'d.
  - **Gemini** — `functionDeclaration` `parameters` + `candidates[].content.parts[].functionCall`.
- **Accepts a full response body _or_ a bare tool-call fragment** — it finds and extracts the call either way.
- **Hand-rolled JSON Schema (draft-07 subset) validator** — no dependencies. Supports `type`, `required`, `properties`, `additionalProperties`, `enum`, `const`, `items` (list and tuple), `minItems`/`maxItems`/`uniqueItems`, `minimum`/`maximum`/`exclusiveMinimum`/`exclusiveMaximum`/`multipleOf`, `minLength`/`maxLength`/`pattern`, `format` (annotation-only), and `anyOf`/`oneOf`/`allOf`/`not`.
- **Per-field findings table:** path, status (`missing` · `wrong type` · `extra` · `bad value` · `out of range` · …), expected, got, and a plain-English detail.
- **LLM-specific hints:** e.g. *"OpenAI returns `arguments` as a JSON string — call `JSON.parse` before validating"* or *"the model hallucinated a field not in your schema — set `additionalProperties: false`."*
- **Auto-corrected response** with a copy button: numeric strings coerced to numbers, extra fields dropped, missing required fields filled from `default`, enum case snapped. Conservative by design — it only makes obvious fixes.
- **Name-mismatch check:** flags when the tool the model *called* isn't the tool your schema *defines* (a dispatcher keyed on the name would silently no-op).
- **Collapsible provider cheatsheet** comparing the three schema formats side by side.
- **Six built-in examples** — one valid + one broken pair per provider — loadable in one click.

## How it works

1. Both inputs are parsed as JSON (with a friendly error if they aren't).
2. The tool definition is normalized to a common `{ name, schema }` shape regardless of provider.
3. The tool call is extracted from a full body or a fragment. OpenAI's stringified `arguments` is `JSON.parse`'d for you (and you're reminded to do it in your own code).
4. The arguments are validated against the schema by a pure, dependency-free validator in [`src/validate.js`](src/validate.js).
5. Findings are turned into a table, plain-English hints, and a best-effort corrected response.

All core logic lives in pure ES modules under `src/` with no DOM access — the page imports them, and so do the tests. Everything runs client-side; there are **no network requests at runtime**.

## Honest limitations

- The validator implements a **subset** of JSON Schema draft-07. It does **not** resolve `$ref`/`definitions`, and it does not apply `if`/`then`/`else`, `patternProperties`, `dependencies`, `propertyNames`, or `contains`. When it sees one of these it says so and **skips** it — so a PASS means "valid apart from the keywords listed as skipped," never a false guarantee.
- `format` is **annotation-only**: a malformed `email`/`date-time`/etc. is noted but never fails validation, matching draft-07's default.
- Auto-correction is deliberately conservative. It will not invent enum values, satisfy a regex, or resolve a name mismatch — those need a human decision. Treat the corrected output as a starting point.
- It validates a **single** tool call. If a response contains several, the first is used and you're told how many were present.

## Comparison

| | **ToolCallLint** | Raw [Ajv](https://ajv.js.org/) | Provider SDK `strict` mode | Hand-checking by hand |
|---|---|---|---|---|
| Understands Claude / OpenAI / Gemini response shapes | ✅ auto-detect + extract | ❌ you extract the args yourself | ✅ but only its own provider | ❌ |
| Handles OpenAI's stringified `arguments` | ✅ parsed for you | ❌ | ✅ | ⚠️ easy to forget |
| LLM-specific, plain-English fix hints | ✅ | ❌ | ❌ | ❌ |
| Auto-corrected response you can copy | ✅ | ❌ | ❌ | ❌ |
| Tool name-mismatch check | ✅ | ❌ | n/a | ⚠️ |
| Runs in the browser, zero setup, no keys | ✅ | ❌ (npm install) | ❌ (needs the SDK + a key) | ✅ |
| Full JSON Schema coverage (`$ref`, etc.) | ⚠️ documented subset | ✅ | varies | n/a |

ToolCallLint is a **debugging aid**, not a replacement for a full validator like Ajv in your production pipeline. Its value is the provider-aware extraction, the plain-English hints, and the zero-setup demo loop.

## Local development

No build step and no dependencies.

```bash
git clone https://github.com/Dukotah/toolcall-lint.git
cd toolcall-lint

# Run the test suite (Node 18+; uses the built-in runner)
node --test

# Serve the static site locally (any static server works)
python3 -m http.server 8000
# then open http://localhost:8000
```

The tests live in `test/*.test.mjs` and import the same pure modules the page uses. CI runs `node --test` on Node 22 (see [`.github/workflows/ci.yml`](.github/workflows/ci.yml)).

## License

MIT © 2026 Dukotah. Part of the [Dukotah](https://github.com/Dukotah) toolkit.
