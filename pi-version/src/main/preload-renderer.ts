import { contextBridge, ipcRenderer, webUtils } from "electron";

contextBridge.exposeInMainWorld("electronAPI", {
  sendPrompt: (text: string, attachments?: unknown[]) => ipcRenderer.invoke("agent:prompt", text, attachments),
  abortAgent: () => ipcRenderer.invoke("agent:abort"),
  setAgentSession: (sessionId: string | null) => ipcRenderer.invoke("agent:set-session", sessionId),
  setSplitRatio: (ratio: number) => ipcRenderer.send("resize:set-split", ratio),
  setChatCollapsed: (collapsed: boolean) => ipcRenderer.send("resize:set-chat-collapsed", collapsed),

  onAgentEvent: (callback: (payload: unknown) => void) => {
    const handler = (_event: Electron.IpcRendererEvent, payload: unknown) => callback(payload);
    ipcRenderer.on("agent:event", handler);
    return () => ipcRenderer.removeListener("agent:event", handler);
  },
  onAgentReady: (callback: (payload: unknown) => void) => {
    const handler = (_event: Electron.IpcRendererEvent, payload: unknown) => callback(payload);
    ipcRenderer.on("agent:ready", handler);
    return () => ipcRenderer.removeListener("agent:ready", handler);
  },
  onAgentError: (callback: (payload: unknown) => void) => {
    const handler = (_event: Electron.IpcRendererEvent, payload: unknown) => callback(payload);
    ipcRenderer.on("agent:error", handler);
    return () => ipcRenderer.removeListener("agent:error", handler);
  },
  onWhatsAppStatus: (callback: (payload: unknown) => void) => {
    const handler = (_event: Electron.IpcRendererEvent, payload: unknown) => callback(payload);
    ipcRenderer.on("whatsapp:status", handler);
    return () => ipcRenderer.removeListener("whatsapp:status", handler);
  },
  onNewMessage: (callback: (payload: unknown) => void) => {
    const handler = (_event: Electron.IpcRendererEvent, payload: unknown) => callback(payload);
    ipcRenderer.on("whatsapp:new-message", handler);
    return () => ipcRenderer.removeListener("whatsapp:new-message", handler);
  },
  onSendConfirmRequest: (callback: (payload: unknown) => void) => {
    const handler = (_event: Electron.IpcRendererEvent, payload: unknown) => callback(payload);
    ipcRenderer.on("send:confirm-request", handler);
    return () => ipcRenderer.removeListener("send:confirm-request", handler);
  },
  respondSendConfirm: (response: { requestId: string; confirmed: boolean; editedMessage?: string }) => {
    ipcRenderer.send("send:confirm-response", response);
  },

  // Session APIs
  listSessions: () => ipcRenderer.invoke("session:list"),
  createSession: (id: string, title: string) => ipcRenderer.invoke("session:create", id, title),
  getSessionMessages: (sessionId: string) => ipcRenderer.invoke("session:get-messages", sessionId),
  saveMessage: (msg: unknown) => ipcRenderer.invoke("session:save-message", msg),
  deleteSession: (id: string) => ipcRenderer.invoke("session:delete", id),
  renameSession: (id: string, title: string) => ipcRenderer.invoke("session:rename", id, title),
  getLastSessionId: () => ipcRenderer.invoke("session:get-last-id"),

  // File utils
  getPathForFile: (file: File) => webUtils.getPathForFile(file),

  // Settings APIs
  getToolPermissions: () => ipcRenderer.invoke("settings:get-tool-permissions"),
  setToolPermissions: (disabledNames: string[]) => ipcRenderer.invoke("settings:set-tool-permissions", disabledNames),
  logout: () => ipcRenderer.invoke("settings:logout"),

  // PAT (Personal Access Token) APIs
  getPatSettings: () => ipcRenderer.invoke("settings:get-pat"),
  setPatSettings: (settings: unknown) => ipcRenderer.invoke("settings:set-pat", settings),
  testPatConnection: (settings: unknown) => ipcRenderer.invoke("pat:test-connection", settings),
  getPatProjects: (settings: unknown) => ipcRenderer.invoke("pat:get-projects", settings),
  submitContribution: (settings: unknown, contribution: unknown) => ipcRenderer.invoke("pat:submit-contribution", settings, contribution),
});
