import assert from "node:assert/strict";
import fs from "node:fs";
import { createRequire } from "node:module";
import vm from "node:vm";
import ts from "typescript";

const require = createRequire(import.meta.url);
const source = fs.readFileSync("src/renderer/agent-events.ts", "utf8");
const { outputText } = ts.transpileModule(source, {
  compilerOptions: {
    module: ts.ModuleKind.CommonJS,
    target: ts.ScriptTarget.ES2022,
  },
});

const module = { exports: {} };
vm.runInNewContext(outputText, {
  module,
  exports: module.exports,
  require,
});

const { applyAgentEvent, createInitialAgentUiState } = module.exports;

// applyAgentEvent now returns { state, messagesToSave } — the second field is
// what App.tsx persists to the chat_messages table. We assert both the UI
// state transition AND the save payload, since the save path drives history
// reload after a restart.
let state = createInitialAgentUiState();

let r = applyAgentEvent(
  state,
  {
    type: "tool_start",
    toolCall: { id: "tool-1", toolName: "get_new_messages", args: { limit: 20 }, status: "running" },
  },
  1000,
);
state = r.state;
assert.equal(state.messages.length, 1);
assert.match(state.messages[0].content, /get_new_messages/);
assert.match(state.messages[0].content, /limit/);
assert.equal(state.toolCalls.size, 1);
// tool_start must NOT persist anything (the call is still running).
assert.equal(r.messagesToSave.length, 0);

r = applyAgentEvent(
  state,
  {
    type: "tool_end",
    toolCall: { id: "tool-1", toolName: "get_new_messages", args: null, status: "done" },
  },
  2000,
);
state = r.state;
assert.equal(state.messages.length, 1);
assert.match(state.messages[0].content, /工具完成/);
assert.match(state.messages[0].content, /get_new_messages/);
assert.match(state.messages[0].content, /limit/);
assert.equal(state.toolCalls.size, 0);
// tool_end persists the finished tool message with kind "tool".
assert.equal(r.messagesToSave.length, 1);
assert.equal(r.messagesToSave[0].id, "tool-tool-1");
assert.equal(r.messagesToSave[0].kind, "tool");
assert.match(r.messagesToSave[0].content, /工具完成/);

// An empty assistant message_end must neither render nor persist.
r = applyAgentEvent(
  state,
  { type: "message_end", chatMessage: { id: "assistant-empty", role: "assistant", content: "", timestamp: 3000 } },
  3000,
);
state = r.state;
assert.equal(state.messages.length, 1);
assert.equal(r.messagesToSave.length, 0);

// A non-empty assistant message_end renders and persists exactly one row.
r = applyAgentEvent(
  state,
  { type: "message_end", chatMessage: { id: "assistant-text", role: "assistant", content: "整理完成", timestamp: 4000 } },
  4000,
);
state = r.state;
assert.equal(state.messages.length, 2);
assert.equal(state.messages[1].content, "整理完成");
assert.equal(r.messagesToSave.length, 1);
assert.equal(r.messagesToSave[0].id, "assistant-text");
assert.equal(r.messagesToSave[0].content, "整理完成");
assert.equal(r.messagesToSave[0].kind, "text");

console.log("agent-events.test.mjs: all assertions passed");
