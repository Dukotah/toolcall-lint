// examples.js — built-in example pairs. Pure data, no DOM.
// Each example: { id, label, provider, kind:"valid"|"broken", schema, response }
// schema/response are STRINGS (pretty-printed JSON) so they drop straight into
// the textareas and round-trip through the same parser the user's input uses.

function pretty(obj) {
  return JSON.stringify(obj, null, 2);
}

// ---- Claude ----
const claudeSchema = {
  name: "get_weather",
  description: "Get the current weather for a location.",
  input_schema: {
    type: "object",
    properties: {
      location: { type: "string", description: "City and state, e.g. San Francisco, CA" },
      unit: { type: "string", enum: ["celsius", "fahrenheit"] },
      days: { type: "integer", minimum: 1, maximum: 10 },
    },
    required: ["location", "unit"],
    additionalProperties: false,
  },
};

const claudeValid = {
  id: "msg_01AbC",
  type: "message",
  role: "assistant",
  content: [
    { type: "text", text: "Let me check the weather." },
    { type: "tool_use", id: "toolu_01X", name: "get_weather", input: { location: "San Francisco, CA", unit: "celsius", days: 3 } },
  ],
  stop_reason: "tool_use",
};

const claudeBroken = {
  id: "msg_01Zed",
  type: "message",
  role: "assistant",
  content: [
    {
      type: "tool_use",
      id: "toolu_02Y",
      name: "get_weather",
      input: { location: "Paris", unit: "kelvin", days: 14, verbose: true },
    },
  ],
  stop_reason: "tool_use",
};

// ---- OpenAI (the stringified-arguments quirk) ----
const openaiSchema = {
  type: "function",
  function: {
    name: "create_ticket",
    description: "Open a support ticket.",
    parameters: {
      type: "object",
      properties: {
        title: { type: "string", minLength: 3 },
        priority: { type: "string", enum: ["low", "medium", "high", "urgent"] },
        assignee_id: { type: "integer" },
        tags: { type: "array", items: { type: "string" }, uniqueItems: true },
      },
      required: ["title", "priority"],
      additionalProperties: false,
    },
  },
};

const openaiValid = {
  id: "chatcmpl-123",
  object: "chat.completion",
  choices: [
    {
      index: 0,
      message: {
        role: "assistant",
        content: null,
        tool_calls: [
          {
            id: "call_abc",
            type: "function",
            function: {
              name: "create_ticket",
              // NOTE: arguments is a JSON STRING — the classic OpenAI quirk.
              arguments: '{"title":"Login page 500s on submit","priority":"high","assignee_id":42,"tags":["auth","p1"]}',
            },
          },
        ],
      },
      finish_reason: "tool_calls",
    },
  ],
};

const openaiBroken = {
  id: "chatcmpl-456",
  object: "chat.completion",
  choices: [
    {
      index: 0,
      message: {
        role: "assistant",
        content: null,
        tool_calls: [
          {
            id: "call_def",
            type: "function",
            function: {
              name: "create_ticket",
              // priority is not in the enum; assignee_id is a numeric STRING;
              // "severity" is hallucinated; title too short; tags has a dup.
              arguments: '{"title":"Hi","priority":"P1","assignee_id":"42","severity":5,"tags":["bug","bug"]}',
            },
          },
        ],
      },
      finish_reason: "tool_calls",
    },
  ],
};

// ---- Gemini ----
const geminiSchema = {
  name: "schedule_meeting",
  description: "Schedule a meeting on the calendar.",
  parameters: {
    type: "object",
    properties: {
      attendees: { type: "array", items: { type: "string", format: "email" }, minItems: 1 },
      start: { type: "string", format: "date-time" },
      duration_minutes: { type: "integer", minimum: 15, maximum: 480 },
      recurring: { type: "boolean" },
    },
    required: ["attendees", "start"],
  },
};

const geminiValid = {
  candidates: [
    {
      content: {
        role: "model",
        parts: [
          {
            functionCall: {
              name: "schedule_meeting",
              args: {
                attendees: ["ada@example.com", "grace@example.com"],
                start: "2026-09-01T15:00:00Z",
                duration_minutes: 30,
                recurring: false,
              },
            },
          },
        ],
      },
      finishReason: "STOP",
    },
  ],
};

const geminiBroken = {
  candidates: [
    {
      content: {
        role: "model",
        parts: [
          {
            functionCall: {
              name: "book_meeting", // name does NOT match the schema's tool name
              args: {
                // attendees missing (required); duration out of range; start wrong type
                start: 1725202800,
                duration_minutes: 600,
                recurring: "yes",
              },
            },
          },
        ],
      },
      finishReason: "STOP",
    },
  ],
};

export const EXAMPLES = [
  { id: "claude-valid", label: "Claude · valid", provider: "claude", kind: "valid", schema: pretty(claudeSchema), response: pretty(claudeValid) },
  { id: "claude-broken", label: "Claude · broken", provider: "claude", kind: "broken", schema: pretty(claudeSchema), response: pretty(claudeBroken) },
  { id: "openai-valid", label: "OpenAI · valid", provider: "openai", kind: "valid", schema: pretty(openaiSchema), response: pretty(openaiValid) },
  { id: "openai-broken", label: "OpenAI · broken", provider: "openai", kind: "broken", schema: pretty(openaiSchema), response: pretty(openaiBroken) },
  { id: "gemini-valid", label: "Gemini · valid", provider: "gemini", kind: "valid", schema: pretty(geminiSchema), response: pretty(geminiValid) },
  { id: "gemini-broken", label: "Gemini · broken", provider: "gemini", kind: "broken", schema: pretty(geminiSchema), response: pretty(geminiBroken) },
];

export function getExample(id) {
  return EXAMPLES.find((e) => e.id === id) || null;
}
