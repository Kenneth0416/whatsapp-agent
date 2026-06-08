import { contextBridge, ipcRenderer } from "electron";

contextBridge.exposeInMainWorld("electronAPI", {
  sendPrompt: (text: string) => ipcRenderer.invoke("agent:prompt", text),
  abortAgent: () => ipcRenderer.invoke("agent:abort"),
  setSplitRatio: (ratio: number) => ipcRenderer.send("resize:set-split", ratio),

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
});
