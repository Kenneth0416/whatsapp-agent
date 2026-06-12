import type { AgentEventPayload, Attachment, ChatMessage, ToolCallInfo } from "../shared/types";

export interface AgentUiState {
  messages: ChatMessage[];
  toolCalls: Map<string, ToolCallInfo>;
  streamingText: string | null;
  isProcessing: boolean;
}

export function createInitialAgentUiState(): AgentUiState {
  return {
    messages: [],
    toolCalls: new Map(),
    streamingText: null,
    isProcessing: false,
  };
}

export interface ApplyResult {
  state: AgentUiState;
  messagesToSave: ChatMessage[];
}

export function applyAgentEvent(
  state: AgentUiState,
  event: AgentEventPayload,
  now = Date.now(),
): ApplyResult {
  switch (event.type) {
    case "message_start":
      return {
        state: { ...state, isProcessing: true, streamingText: "" },
        messagesToSave: [],
      };

    case "message_update":
      return {
        state: event.text == null ? state : { ...state, streamingText: event.text },
        messagesToSave: [],
      };

    case "message_end": {
      const next = finishAssistantMessage(state, event.chatMessage);
      const toSave: ChatMessage[] = [];
      if (event.chatMessage && event.chatMessage.content.trim()) {
        toSave.push({ ...event.chatMessage, kind: event.chatMessage.kind ?? "text" });
      }
      return { state: next, messagesToSave: toSave };
    }

    case "tool_start":
      return {
        state: event.toolCall ? startToolCall(state, event.toolCall, now) : state,
        messagesToSave: [],
      };

    case "tool_end": {
      const next = event.toolCall ? finishToolCall(state, event.toolCall, now) : state;
      const toSave: ChatMessage[] = [];
      if (event.toolCall) {
        const toolMsg = next.messages.find((m) => m.id === toolMessageId(event.toolCall!.id));
        if (toolMsg) {
          toSave.push({ ...toolMsg, kind: "tool" });
        }
      }
      return { state: next, messagesToSave: toSave };
    }

    case "agent_end":
      return {
        state: { ...state, isProcessing: false },
        messagesToSave: [],
      };
  }
}

export function appendUserMessage(state: AgentUiState, content: string, now = Date.now(), attachments?: Attachment[]): AgentUiState {
  return {
    ...state,
    isProcessing: true,
    messages: [
      ...state.messages,
      {
        id: `user-${now}`,
        role: "user",
        content,
        timestamp: now,
        attachments,
      },
    ],
  };
}

export function appendErrorMessage(state: AgentUiState, content: string, now = Date.now()): AgentUiState {
  return {
    ...state,
    isProcessing: false,
    streamingText: null,
    messages: [
      ...state.messages,
      {
        id: `error-${now}`,
        role: "assistant",
        content,
        timestamp: now,
      },
    ],
  };
}

function finishAssistantMessage(state: AgentUiState, chatMessage: ChatMessage | undefined): AgentUiState {
  if (!chatMessage) return { ...state, streamingText: null };
  if (!chatMessage.content.trim()) return { ...state, streamingText: null };
  return {
    ...state,
    streamingText: null,
    messages: [...state.messages, chatMessage],
  };
}

function startToolCall(state: AgentUiState, toolCall: ToolCallInfo, now: number): AgentUiState {
  const nextToolCalls = new Map(state.toolCalls).set(toolCall.id, toolCall);
  return {
    ...state,
    toolCalls: nextToolCalls,
    messages: [
      ...state.messages,
      {
        id: toolMessageId(toolCall.id),
        role: "assistant",
        kind: "tool",
        content: formatToolCall(toolCall),
        timestamp: now,
      },
    ],
  };
}

function finishToolCall(state: AgentUiState, toolCall: ToolCallInfo, now: number): AgentUiState {
  const previous = state.toolCalls.get(toolCall.id);
  const completedToolCall: ToolCallInfo = {
    ...toolCall,
    args: toolCall.args ?? previous?.args ?? null,
  };
  const nextToolCalls = new Map(state.toolCalls);
  nextToolCalls.delete(toolCall.id);

  let updatedExistingMessage = false;
  const messages = state.messages.map((message) => {
    if (message.id !== toolMessageId(toolCall.id)) return message;
    updatedExistingMessage = true;
    return {
      ...message,
      content: formatToolCall(completedToolCall),
      timestamp: now,
    };
  });

  if (!updatedExistingMessage) {
    messages.push({
      id: toolMessageId(toolCall.id),
      role: "assistant",
      kind: "tool",
      content: formatToolCall(completedToolCall),
      timestamp: now,
    });
  }

  return {
    ...state,
    toolCalls: nextToolCalls,
    messages,
  };
}

function formatToolCall(toolCall: ToolCallInfo): string {
  const statusLabel = toolCall.status === "running"
    ? "調用工具"
    : toolCall.status === "error"
      ? "工具失敗"
      : "工具完成";
  const args = formatArgs(toolCall.args);
  return args ? `${statusLabel}：${toolCall.toolName}\n參數：${args}` : `${statusLabel}：${toolCall.toolName}`;
}

function formatArgs(args: unknown): string {
  if (args == null) return "";
  if (typeof args === "object" && !Array.isArray(args) && Object.keys(args).length === 0) return "";
  try {
    return JSON.stringify(args);
  } catch {
    return String(args);
  }
}

function toolMessageId(toolCallId: string): string {
  return `tool-${toolCallId}`;
}
