export const IPC = {
  // Renderer → Main
  AGENT_PROMPT: "agent:prompt",
  AGENT_ABORT: "agent:abort",
  RESIZE_SET_SPLIT: "resize:set-split",
  SEND_CONFIRM_RESPONSE: "send:confirm-response",

  // Main → Renderer
  AGENT_EVENT: "agent:event",
  AGENT_READY: "agent:ready",
  AGENT_ERROR: "agent:error",
  WHATSAPP_STATUS: "whatsapp:status",
  WHATSAPP_NEW_MESSAGE: "whatsapp:new-message",
  SEND_CONFIRM_REQUEST: "send:confirm-request",
} as const;
