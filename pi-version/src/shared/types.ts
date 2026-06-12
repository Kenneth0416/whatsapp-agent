// --- WhatsApp domain types (unchanged) ---

/**
 * What kind of media the message carries. `null` when the message is plain
 * text. `image` is fed to the model as a multimodal `image_url` block; `file`
 * is exposed to the model as descriptive text (filename, mime, size) plus a
 * path that the renderer UI can open on demand.
 */
export type MediaKind = "image" | "file" | null;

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
  // Media metadata. `media_path` points at a file under userData/media/ — the
  // binary itself is never stored in SQLite, only the path.
  media_kind?: MediaKind;
  media_mime?: string | null;
  media_filename?: string | null;
  media_path?: string | null;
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

export interface Attachment {
  filePath?: string;
  data?: string;
  mimeType: string;
  name: string;
  previewUrl?: string;
}

export interface ChatMessage {
  id: string;
  role: "user" | "assistant";
  content: string;
  timestamp: number;
  kind?: "text" | "tool";
  attachments?: Attachment[];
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

// --- Chat session types ---

export interface ChatSession {
  id: string;
  title: string;
  created_at: number;
  updated_at: number;
}

export interface StoredChatMessage {
  id: string;
  session_id: string;
  role: "user" | "assistant";
  content: string;
  kind?: "text" | "tool";
  timestamp: number;
}

// --- Settings types ---

export interface ToolPermission {
  name: string;
  label: string;
  description: string;
  enabled: boolean;
}

export interface AppSettings {
  toolPermissions: ToolPermission[];
}

// --- PAT (Personal Access Token) types ---

export interface PatSettings {
  token: string;       // pat_xxx
  baseUrl: string;     // e.g. https://onyxplat.top
  agentName: string;   // source_agent identifier
  enabled: boolean;    // whether PAT integration is active
}

export interface PatProject {
  id: string;
  name: string;
}

export interface PatContribution {
  summary: string;
  kind?: "work" | "commit" | "note" | "review" | "deploy";
  project_id?: string;
  source_agent?: string;
  visibility?: "project" | "self";
  confidence?: number;
  repo?: string;
  branch?: string;
  sha?: string;
  files_changed?: number;
  insertions?: number;
  deletions?: number;
  diff_summary?: string;
  local_run_id?: string;
  client_id?: string;
}

export interface PatContributionResult {
  success: boolean;
  event_id?: string;
  deduped?: boolean;
  error?: string;
}

// --- Send confirmation types ---

export interface AttachmentInfo {
  name: string;
  mimeType: string;
  previewDataUrl?: string;
}

export interface SendConfirmRequest {
  requestId: string;
  contactName: string;
  contactId: string;
  message: string;
  attachments: AttachmentInfo[];
}

export interface SendConfirmResponse {
  requestId: string;
  confirmed: boolean;
  editedMessage?: string;
}
