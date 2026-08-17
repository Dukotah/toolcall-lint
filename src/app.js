// app.js — thin DOM glue. All logic lives in the pure modules; this file only
// reads inputs, calls lint(), and renders. User-controlled text is inserted via
// textContent / createElement — never innerHTML with raw input.

import { lint } from "./lint.js";
import { EXAMPLES, getExample } from "./examples.js";
import { providerCheatsheet } from "./hints.js";

const $ = (sel) => document.querySelector(sel);

const els = {
  schema: $("#schema"),
  response: $("#response"),
  schemaFormat: $("#schemaFormat"),
  responseFormat: $("#responseFormat"),
  run: $("#run"),
  clear: $("#clear"),
  examples: $("#examples"),
  banner: $("#banner"),
  detected: $("#detected"),
  warnings: $("#warnings"),
  hints: $("#hints"),
  table: $("#table"),
  tableWrap: $("#tableWrap"),
  corrected: $("#corrected"),
  copyCorrected: $("#copyCorrected"),
  correctedWrap: $("#correctedWrap"),
  changes: $("#changes"),
  cheatsheet: $("#cheatsheet"),
};

// ---------- helpers ----------
function el(tag, props = {}, children = []) {
  const node = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (k === "class") node.className = v;
    else if (k === "text") node.textContent = v;
    else if (k === "html") throw new Error("no raw html");
    else if (k.startsWith("aria-") || k === "role" || k === "title" || k === "tabindex")
      node.setAttribute(k, v);
    else node[k] = v;
  }
  for (const c of [].concat(children)) {
    if (c == null) continue;
    node.appendChild(typeof c === "string" ? document.createTextNode(c) : c);
  }
  return node;
}

function clear(node) {
  while (node.firstChild) node.removeChild(node.firstChild);
}

function shortVal(v) {
  if (v === undefined) return "(absent)";
  try {
    const s = JSON.stringify(v);
    return s.length > 80 ? s.slice(0, 77) + "…" : s;
  } catch {
    return String(v);
  }
}

// ---------- rendering ----------
function renderBanner(state, result) {
  const b = els.banner;
  clear(b);
  b.className = "banner";
  if (state === "empty") {
    b.classList.add("banner-idle");
    b.appendChild(el("strong", { text: "Ready" }));
    b.appendChild(el("span", { text: "Paste a tool schema and a model response, or load an example, then press Validate." }));
    return;
  }
  if (result.fatal) {
    b.classList.add("banner-error");
    b.appendChild(el("strong", { text: "Cannot validate" }));
    b.appendChild(el("span", { text: result.fatal }));
    return;
  }
  if (result.valid) {
    b.classList.add("banner-pass");
    b.appendChild(el("strong", { text: "PASS" }));
    b.appendChild(el("span", { text: "The tool call satisfies the schema." }));
  } else {
    b.classList.add("banner-fail");
    const n = result.errors.length + (result.toolName && result.calledName && result.toolName !== result.calledName ? 0 : 0);
    b.appendChild(el("strong", { text: "FAIL" }));
    b.appendChild(el("span", { text: `${result.errors.length} problem${result.errors.length === 1 ? "" : "s"} found.` }));
  }
}

function renderDetected(result) {
  const d = els.detected;
  clear(d);
  if (!result || result.fatal && !result.schemaFormat) {
    d.hidden = true;
    return;
  }
  d.hidden = false;
  const pill = (label, val) => el("span", { class: "pill" }, [el("span", { class: "pill-k", text: label }), el("span", { class: "pill-v", text: val })]);
  d.appendChild(pill("schema format", result.schemaFormat || "?"));
  d.appendChild(pill("response format", result.responseFormat || "?"));
  if (result.toolName) d.appendChild(pill("schema tool", result.toolName));
  if (result.calledName) {
    const mismatch = result.toolName && result.calledName !== result.toolName;
    const p = pill("model called", result.calledName);
    if (mismatch) p.classList.add("pill-bad");
    d.appendChild(p);
  }
}

function renderWarnings(result) {
  const w = els.warnings;
  clear(w);
  const list = (result && result.warnings) || [];
  w.hidden = list.length === 0;
  for (const msg of list) {
    w.appendChild(el("div", { class: "note note-info" }, [el("span", { text: msg })]));
  }
}

function renderHints(result) {
  const h = els.hints;
  clear(h);
  const list = (result && result.hints) || [];
  h.hidden = list.length === 0;
  for (const hint of list) {
    h.appendChild(el("div", { class: `note note-${hint.severity}` }, [
      el("span", { class: "note-tag", text: hint.severity }),
      el("span", { text: hint.text }),
    ]));
  }
}

const STATUS_LABEL = {
  correct: "ok",
  "wrong-type": "wrong type",
  missing: "missing",
  extra: "extra",
  "bad-enum": "bad value",
  "out-of-range": "out of range",
  "too-short": "too short",
  "too-long": "too long",
  pattern: "pattern",
  format: "format",
  unsupported: "unsupported",
  "schema-error": "schema error",
};

function renderTable(result) {
  const wrap = els.tableWrap;
  const t = els.table;
  clear(t);
  const errors = (result && result.findings ? result.findings.filter((f) => f.status !== "correct") : []);
  if (!result || result.fatal || errors.length === 0) {
    wrap.hidden = true;
    return;
  }
  wrap.hidden = false;
  const thead = el("thead", {}, el("tr", {}, [
    el("th", { text: "path" }),
    el("th", { text: "status" }),
    el("th", { text: "expected" }),
    el("th", { text: "got" }),
    el("th", { text: "detail" }),
  ]));
  const tbody = el("tbody");
  for (const f of errors) {
    tbody.appendChild(el("tr", {}, [
      el("td", { class: "mono", text: f.path || "(root)" }),
      el("td", {}, el("span", { class: `status status-${f.status}`, text: STATUS_LABEL[f.status] || f.status })),
      el("td", { class: "mono", text: typeof f.expected === "object" ? shortVal(f.expected) : String(f.expected) }),
      el("td", { class: "mono", text: shortVal(f.got) }),
      el("td", { text: f.message }),
    ]));
  }
  t.appendChild(thead);
  t.appendChild(tbody);
}

function renderCorrected(result) {
  const wrap = els.correctedWrap;
  if (!result || result.fatal || result.corrected === undefined) {
    wrap.hidden = true;
    return;
  }
  // Only show the corrected block when there was something to fix, OR when
  // invalid (so the user always has a starting point).
  if (result.valid && result.changes.length === 0) {
    wrap.hidden = true;
    return;
  }
  wrap.hidden = false;
  els.corrected.textContent = JSON.stringify(result.corrected, null, 2);
  const c = els.changes;
  clear(c);
  if (result.changes.length === 0) {
    c.appendChild(el("li", { text: "No automatic coercions were applied (the errors need a human decision)." }));
  } else {
    for (const ch of result.changes) {
      const desc = describeChange(ch);
      c.appendChild(el("li", {}, [el("code", { class: "mono", text: ch.path || "(root)" }), " — ", desc]));
    }
  }
}

function describeChange(ch) {
  switch (ch.action) {
    case "coerce-string-to-number":
      return `parsed string ${shortVal(ch.from)} to number ${ch.to}`;
    case "coerce-string-to-boolean":
      return `parsed string ${shortVal(ch.from)} to boolean ${ch.to}`;
    case "coerce-to-string":
      return `stringified ${shortVal(ch.from)} to ${shortVal(ch.to)}`;
    case "drop-extra-property":
      return `dropped extra property (value ${shortVal(ch.from)})`;
    case "fill-missing-required":
      return `filled missing required with ${shortVal(ch.to)}`;
    case "fix-enum-case":
      return `snapped ${shortVal(ch.from)} to enum member ${shortVal(ch.to)}`;
    default:
      return ch.action;
  }
}

// ---------- run ----------
function run() {
  const schemaText = els.schema.value;
  const responseText = els.response.value;
  if (schemaText.trim() === "" && responseText.trim() === "") {
    renderBanner("empty");
    renderDetected(null);
    renderWarnings(null);
    renderHints(null);
    renderTable(null);
    renderCorrected(null);
    return;
  }
  const result = lint({
    schemaText,
    responseText,
    schemaFormat: els.schemaFormat.value,
    responseFormat: els.responseFormat.value,
  });
  renderBanner("run", result);
  renderDetected(result);
  renderWarnings(result);
  renderHints(result);
  renderTable(result);
  renderCorrected(result);
}

// ---------- examples ----------
function buildExampleButtons() {
  const wrap = els.examples;
  clear(wrap);
  for (const ex of EXAMPLES) {
    const btn = el("button", {
      class: `chip chip-${ex.kind}`,
      type: "button",
      text: ex.label,
      "aria-label": `Load ${ex.label} example`,
    });
    btn.addEventListener("click", () => loadExample(ex.id));
    wrap.appendChild(btn);
  }
}

function loadExample(id) {
  const ex = getExample(id);
  if (!ex) return;
  els.schema.value = ex.schema;
  els.response.value = ex.response;
  els.schemaFormat.value = "auto";
  els.responseFormat.value = "auto";
  run();
  els.banner.scrollIntoView({ behavior: "smooth", block: "nearest" });
}

// ---------- cheatsheet ----------
function buildCheatsheet() {
  const body = els.cheatsheet;
  clear(body);
  for (const row of providerCheatsheet) {
    const card = el("div", { class: "cheat-card" }, [
      el("h4", { text: row.provider }),
      cheatRow("definition key", row.definitionKey),
      cheatRow("definition shape", row.definitionShape, true),
      cheatRow("tool-call location", row.callShape, true),
      cheatRow("arguments type", row.argsType),
      cheatRow("parse note", row.parseNote),
    ]);
    body.appendChild(card);
  }
}

function cheatRow(label, value, mono) {
  return el("div", { class: "cheat-row" }, [
    el("span", { class: "cheat-label", text: label }),
    el("span", { class: mono ? "cheat-val mono" : "cheat-val", text: value }),
  ]);
}

// ---------- copy ----------
async function copyCorrected() {
  const text = els.corrected.textContent;
  try {
    await navigator.clipboard.writeText(text);
    flashCopy("Copied");
  } catch {
    // Fallback for browsers without clipboard permission.
    const r = document.createRange();
    r.selectNodeContents(els.corrected);
    const sel = window.getSelection();
    sel.removeAllRanges();
    sel.addRange(r);
    flashCopy("Selected — press Ctrl/Cmd+C");
  }
}

let copyTimer = null;
function flashCopy(msg) {
  els.copyCorrected.textContent = msg;
  clearTimeout(copyTimer);
  copyTimer = setTimeout(() => {
    els.copyCorrected.textContent = "Copy";
  }, 1600);
}

// ---------- wire up ----------
function init() {
  buildExampleButtons();
  buildCheatsheet();
  els.run.addEventListener("click", run);
  els.clear.addEventListener("click", () => {
    els.schema.value = "";
    els.response.value = "";
    run();
    els.schema.focus();
  });
  els.copyCorrected.addEventListener("click", copyCorrected);
  els.schemaFormat.addEventListener("change", run);
  els.responseFormat.addEventListener("change", run);
  // Ctrl/Cmd+Enter from either textarea validates.
  for (const ta of [els.schema, els.response]) {
    ta.addEventListener("keydown", (e) => {
      if ((e.ctrlKey || e.metaKey) && e.key === "Enter") {
        e.preventDefault();
        run();
      }
    });
  }
  renderBanner("empty");
}

init();
