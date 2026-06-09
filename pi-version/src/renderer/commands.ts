export interface SlashCommand {
  name: string;
  args: string;
  description: string;
  buildPrompt?: (rawArgs: string) => string;
}

export const COMMANDS: SlashCommand[] = [
  {
    name: "send",
    args: "<contact> <message>",
    description: "发送消息给联系人",
    buildPrompt(raw) {
      const i = raw.indexOf(" ");
      if (i === -1) return raw ? `Send a message to ${raw}` : "Send a message";
      return `Send a message to ${raw.slice(0, i)}: ${raw.slice(i + 1)}`;
    },
  },
  {
    name: "chats",
    args: "[limit]",
    description: "查看最近的聊天列表",
    buildPrompt(raw) {
      const n = parseInt(raw, 10);
      return n > 0 ? `List my ${n} most recent chats` : "List my recent chats";
    },
  },
  {
    name: "history",
    args: "<contact> [limit]",
    description: "查看与联系人的聊天记录",
    buildPrompt(raw) {
      const parts = raw.trim().split(/\s+/);
      const contact = parts[0];
      const limit = parseInt(parts[1], 10);
      if (!contact) return "Show me my chat history";
      return limit > 0
        ? `Show me the last ${limit} messages with ${contact}`
        : `Show me messages with ${contact}`;
    },
  },
  {
    name: "stats",
    args: "",
    description: "查看消息统计",
    buildPrompt() {
      return "Show me my message statistics";
    },
  },
  {
    name: "inbox",
    args: "[limit]",
    description: "查看最近收到的新消息",
    buildPrompt(raw) {
      const n = parseInt(raw, 10);
      return n > 0 ? `Check my last ${n} incoming messages` : "Check my recent incoming messages";
    },
  },
  {
    name: "summary",
    args: "<contact>",
    description: "总结与联系人的近期对话",
    buildPrompt(raw) {
      return raw.trim()
        ? `Summarize my recent conversation with ${raw.trim()}`
        : "Summarize a recent conversation";
    },
  },
  {
    name: "draft",
    args: "<contact> <topic>",
    description: "帮我草拟一条消息",
    buildPrompt(raw) {
      const i = raw.indexOf(" ");
      if (i === -1) return raw ? `Help me draft a message to ${raw}` : "Help me draft a message";
      return `Help me draft a message to ${raw.slice(0, i)} about: ${raw.slice(i + 1)}`;
    },
  },
  {
    name: "translate",
    args: "<text>",
    description: "翻译文本",
    buildPrompt(raw) {
      return raw.trim()
        ? `Translate the following text: ${raw.trim()}`
        : "Translate some text for me";
    },
  },
  {
    name: "broadcast",
    args: "<message>",
    description: "群发消息给多个联系人",
    buildPrompt(raw) {
      return raw.trim()
        ? `I want to broadcast this message to multiple contacts: ${raw.trim()}`
        : "I want to broadcast a message to multiple contacts";
    },
  },
  {
    name: "help",
    args: "",
    description: "显示所有可用指令",
  },
  {
    name: "status",
    args: "",
    description: "查看 WhatsApp 连接状态",
  },
  {
    name: "clear",
    args: "",
    description: "清空当前对话",
  },
];

export function filterCommands(query: string): SlashCommand[] {
  const q = query.toLowerCase();
  if (!q) return COMMANDS;
  return COMMANDS.filter((c) => c.name.startsWith(q));
}

export function parseCommandInput(input: string): { command: SlashCommand; rawArgs: string } | null {
  if (!input.startsWith("/")) return null;
  const spaceIndex = input.indexOf(" ");
  const name = spaceIndex === -1 ? input.slice(1) : input.slice(1, spaceIndex);
  const rawArgs = spaceIndex === -1 ? "" : input.slice(spaceIndex + 1);
  const command = COMMANDS.find((c) => c.name === name);
  if (!command) return null;
  return { command, rawArgs };
}
