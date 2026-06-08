import { contextBridge, ipcRenderer } from "electron";

contextBridge.exposeInMainWorld("__waMessageBridge", (data: unknown) => {
  ipcRenderer.send("wa:new-message-raw", data);
});
