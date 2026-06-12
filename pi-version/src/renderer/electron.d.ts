interface ElectronAPI {
  sendPrompt: (text: string, attachments?: import("../shared/types").Attachment[]) => Promise<void>;
  abortAgent: () => Promise<void>;
  setAgentSession: (sessionId: string | null) => Promise<void>;
  setSplitRatio: (ratio: number) => void;
  setChatCollapsed: (collapsed: boolean) => void;
  onAgentEvent: (callback: (payload: import("../shared/types").AgentEventPayload) => void) => () => void;
  onAgentReady: (callback: (payload: import("../shared/types").AgentReadyPayload) => void) => () => void;
  onAgentError: (callback: (payload: import("../shared/types").AgentErrorPayload) => void) => () => void;
  onWhatsAppStatus: (callback: (payload: import("../shared/types").WhatsAppStatusPayload) => void) => () => void;
  onNewMessage: (callback: (payload: import("../shared/types").NewMessagePayload) => void) => () => void;
  onSendConfirmRequest: (callback: (payload: import("../shared/types").SendConfirmRequest) => void) => () => void;
  respondSendConfirm: (response: import("../shared/types").SendConfirmResponse) => void;

  // Session APIs
  listSessions: () => Promise<import("../shared/types").ChatSession[]>;
  createSession: (id: string, title: string) => Promise<import("../shared/types").ChatSession>;
  getSessionMessages: (sessionId: string) => Promise<import("../shared/types").StoredChatMessage[]>;
  saveMessage: (msg: import("../shared/types").StoredChatMessage) => Promise<void>;
  deleteSession: (id: string) => Promise<void>;
  renameSession: (id: string, title: string) => Promise<void>;
  getLastSessionId: () => Promise<string | undefined>;

  // File utils
  getPathForFile: (file: File) => string;

  // Settings APIs
  getToolPermissions: () => Promise<import("../shared/types").ToolPermission[]>;
  setToolPermissions: (disabledNames: string[]) => Promise<void>;
  logout: () => Promise<void>;

  // PAT (Personal Access Token) APIs
  getPatSettings: () => Promise<import("../shared/types").PatSettings>;
  setPatSettings: (settings: import("../shared/types").PatSettings) => Promise<void>;
  testPatConnection: (settings: import("../shared/types").PatSettings) => Promise<{ success: boolean; error?: string }>;
  getPatProjects: (settings: import("../shared/types").PatSettings) => Promise<import("../shared/types").PatProject[]>;
  submitContribution: (settings: import("../shared/types").PatSettings, contribution: import("../shared/types").PatContribution) => Promise<import("../shared/types").PatContributionResult>;
}

interface Window {
  electronAPI: ElectronAPI;
}
