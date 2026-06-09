import assert from "node:assert/strict";
import fs from "node:fs";
import { createRequire } from "node:module";
import vm from "node:vm";
import ts from "typescript";

const require = createRequire(import.meta.url);
const source = fs.readFileSync("src/renderer/commands.ts", "utf8");
const { outputText } = ts.transpileModule(source, {
  compilerOptions: {
    module: ts.ModuleKind.CommonJS,
    target: ts.ScriptTarget.ES2022,
  },
});

const module = { exports: {} };
vm.runInNewContext(outputText, { module, exports: module.exports, require });

const { COMMANDS, filterCommands, parseCommandInput } = module.exports;

// Registry has 12 commands
assert.equal(COMMANDS.length, 12);

// filterCommands
assert.equal(filterCommands("").length, 12);
assert.equal(filterCommands("se").length, 1);
assert.equal(filterCommands("se")[0].name, "send");
assert.equal(filterCommands("st").length, 2); // stats, status
assert.equal(filterCommands("xyz").length, 0);

// parseCommandInput
assert.equal(parseCommandInput("hello"), null);
assert.equal(parseCommandInput("/nonexistent"), null);

const send = parseCommandInput("/send Kenny hello there");
assert.equal(send.command.name, "send");
assert.equal(send.rawArgs, "Kenny hello there");

const stats = parseCommandInput("/stats");
assert.equal(stats.command.name, "stats");
assert.equal(stats.rawArgs, "");

// buildPrompt — send
assert.equal(
  COMMANDS.find((c) => c.name === "send").buildPrompt("Kenny hello there"),
  "Send a message to Kenny: hello there",
);
assert.equal(
  COMMANDS.find((c) => c.name === "send").buildPrompt("Kenny"),
  "Send a message to Kenny",
);
assert.equal(
  COMMANDS.find((c) => c.name === "send").buildPrompt(""),
  "Send a message",
);

// buildPrompt — chats
assert.equal(
  COMMANDS.find((c) => c.name === "chats").buildPrompt("10"),
  "List my 10 most recent chats",
);
assert.equal(
  COMMANDS.find((c) => c.name === "chats").buildPrompt(""),
  "List my recent chats",
);

// buildPrompt — history
assert.equal(
  COMMANDS.find((c) => c.name === "history").buildPrompt("John 50"),
  "Show me the last 50 messages with John",
);
assert.equal(
  COMMANDS.find((c) => c.name === "history").buildPrompt("John"),
  "Show me messages with John",
);

// buildPrompt — summary
assert.equal(
  COMMANDS.find((c) => c.name === "summary").buildPrompt("Alice"),
  "Summarize my recent conversation with Alice",
);

// buildPrompt — draft
assert.equal(
  COMMANDS.find((c) => c.name === "draft").buildPrompt("Bob meeting tomorrow"),
  "Help me draft a message to Bob about: meeting tomorrow",
);

// buildPrompt — translate
assert.equal(
  COMMANDS.find((c) => c.name === "translate").buildPrompt("你好世界"),
  "Translate the following text: 你好世界",
);

// Client-side commands have no buildPrompt
assert.equal(COMMANDS.find((c) => c.name === "help").buildPrompt, undefined);
assert.equal(COMMANDS.find((c) => c.name === "status").buildPrompt, undefined);
assert.equal(COMMANDS.find((c) => c.name === "clear").buildPrompt, undefined);

console.log("All command tests passed.");
