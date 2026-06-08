interface ElectronAPI {
  sendPrompt: (text: string) => Promise<void>;
  abortAgent: () => Promise<void>;
  setSplitRatio: (ratio: number) => void;
  onAgentEvent: (callback: (payload: import("../shared/types").AgentEventPayload) => void) => () => void;
  onAgentReady: (callback: (payload: import("../shared/types").AgentReadyPayload) => void) => () => void;
  onAgentError: (callback: (payload: import("../shared/types").AgentErrorPayload) => void) => () => void;
  onWhatsAppStatus: (callback: (payload: import("../shared/types").WhatsAppStatusPayload) => void) => () => void;
  onNewMessage: (callback: (payload: import("../shared/types").NewMessagePayload) => void) => () => void;
}

interface Window {
  electronAPI: ElectronAPI;
}
