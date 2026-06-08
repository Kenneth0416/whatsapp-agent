// --- WhatsApp domain types (unchanged) ---

export interface Message {
  id?: number;
  chat_id: string;
  sender_id: string;
  sender_name: string | null;
  content: string;
  direction: "incoming" | "outgoing";
  is_group: boolean;
  timestamp: number;
  wa_msg_id: string;
}

export interface ChatInfo {
  chat_id: string;
  name: string;
  is_group: boolean;
  unread_count: number;
}

export interface ContactMatch {
  id: string;
  name: string;
}

export interface MessageStats {
  total: number;
  by_contact: Array<{
    sender_id: string;
    sender_name: string;
    count: number;
  }>;
}

// --- IPC payload types ---

export type WhatsAppStatus = "authenticating" | "authenticated" | "syncing" | "ready" | "crashed";

export interface AgentReadyPayload {
  model: string;
}

export interface AgentErrorPayload {
  message: string;
}

export interface WhatsAppStatusPayload {
  status: WhatsAppStatus;
}

export interface NewMessagePayload {
  sender_name: string | null;
  content: string;
  chat_id: string;
  timestamp: number;
}

export interface ChatMessage {
  id: string;
  role: "user" | "assistant";
  content: string;
  timestamp: number;
}

export interface ToolCallInfo {
  id: string;
  toolName: string;
  args: unknown;
  status: "running" | "done" | "error";
}

export interface AgentEventPayload {
  type: "message_start" | "message_update" | "message_end" | "tool_start" | "tool_end" | "agent_end";
  chatMessage?: ChatMessage;
  toolCall?: ToolCallInfo;
  text?: string;
}
