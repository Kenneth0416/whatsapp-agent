# Send Confirmation Card Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Add an editable confirmation card in the React chat UI that intercepts `send_message` tool calls, letting the user review/edit the message before it's sent via WhatsApp.

**Architecture:** Main process intercepts the send flow via a `confirmSend` callback passed through `AgentRuntime` to `tools.ts`. The callback sends an IPC request to the renderer, which shows a confirmation card with an editable textarea. The user confirms (optionally with edited text) or cancels, and the response flows back to main via IPC, resolving a Promise that gates the actual send.

**Tech Stack:** Electron IPC (contextBridge), React (useState/useEffect), TypeScript

---

## File Map

| File | Action | Responsibility |
|------|--------|---------------|
| `src/shared/types.ts` | Modify | Add `SendConfirmRequest` and `SendConfirmResponse` types |
| `src/shared/ipc-channels.ts` | Modify | Add two new IPC channel constants |
| `src/main/tools.ts` | Modify | Accept `confirmSend` callback, gate sends behind it |
| `src/main/agent-runtime.ts` | Modify | Accept and forward `confirmSend` to `createWhatsAppTools` |
| `src/main/main.ts` | Modify | Create `confirmSend` implementation wired to IPC |
| `src/main/preload-renderer.ts` | Modify | Expose `onSendConfirmRequest` + `respondSendConfirm` |
| `src/renderer/electron.d.ts` | Modify | Add type declarations for new preload APIs |
| `src/renderer/components/SendConfirmCard.tsx` | Create | Confirmation card UI with editable textarea |
| `src/renderer/App.tsx` | Modify | Manage pending confirmation state, render card |
| `src/renderer/App.css` | Modify | Styles for confirmation card |

---

### Task 1: Shared Types and IPC Channels

**Files:**
- Modify: `src/shared/types.ts:117-119` (after `AppSettings`)
- Modify: `src/shared/ipc-channels.ts:1-13`

- [ ] **Step 1: Add confirmation types to `src/shared/types.ts`**

Append after the `AppSettings` interface at the end of the file:

```ts
// --- Send confirmation types ---

export interface SendConfirmRequest {
  requestId: string;
  contactName: string;
  contactId: string;
  message: string;
  hasAttachments: boolean;
}

export interface SendConfirmResponse {
  requestId: string;
  confirmed: boolean;
  editedMessage?: string;
}
```

- [ ] **Step 2: Add IPC channels to `src/shared/ipc-channels.ts`**

Add two new channels to the `IPC` object:

```ts
export const IPC = {
  // Renderer -> Main
  AGENT_PROMPT: "agent:prompt",
  AGENT_ABORT: "agent:abort",
  RESIZE_SET_SPLIT: "resize:set-split",
  SEND_CONFIRM_RESPONSE: "send:confirm-response",

  // Main -> Renderer
  AGENT_EVENT: "agent:event",
  AGENT_READY: "agent:ready",
  AGENT_ERROR: "agent:error",
  WHATSAPP_STATUS: "whatsapp:status",
  WHATSAPP_NEW_MESSAGE: "whatsapp:new-message",
  SEND_CONFIRM_REQUEST: "send:confirm-request",
} as const;
```

- [ ] **Step 3: Verify build**

Run: `cd /Users/kennethkwok/Documents/isbim/whatsapp_bot/pi-version && npx tsc --noEmit`
Expected: No errors

- [ ] **Step 4: Commit**

```bash
git add src/shared/types.ts src/shared/ipc-channels.ts
git commit -m "feat: add send confirmation IPC types and channels"
```

---

### Task 2: Preload and Type Declarations

**Files:**
- Modify: `src/main/preload-renderer.ts:1-50`
- Modify: `src/renderer/electron.d.ts:1-31`

- [ ] **Step 1: Add confirmation APIs to preload**

In `src/main/preload-renderer.ts`, add two new methods inside the `contextBridge.exposeInMainWorld("electronAPI", { ... })` object, after the `onNewMessage` handler:

```ts
  onSendConfirmRequest: (callback: (payload: unknown) => void) => {
    const handler = (_event: Electron.IpcRendererEvent, payload: unknown) => callback(payload);
    ipcRenderer.on("send:confirm-request", handler);
    return () => ipcRenderer.removeListener("send:confirm-request", handler);
  },
  respondSendConfirm: (response: { requestId: string; confirmed: boolean; editedMessage?: string }) => {
    ipcRenderer.send("send:confirm-response", response);
  },
```

- [ ] **Step 2: Add type declarations to `src/renderer/electron.d.ts`**

Add two new methods to the `ElectronAPI` interface, after `onNewMessage`:

```ts
  onSendConfirmRequest: (callback: (payload: import("../shared/types").SendConfirmRequest) => void) => () => void;
  respondSendConfirm: (response: import("../shared/types").SendConfirmResponse) => void;
```

- [ ] **Step 3: Verify build**

Run: `cd /Users/kennethkwok/Documents/isbim/whatsapp_bot/pi-version && npx tsc --noEmit`
Expected: No errors

- [ ] **Step 4: Commit**

```bash
git add src/main/preload-renderer.ts src/renderer/electron.d.ts
git commit -m "feat: expose send confirmation IPC in preload bridge"
```

---

### Task 3: Wire Up Main Process IPC

**Files:**
- Modify: `src/main/main.ts:1-258`

- [ ] **Step 1: Add import for `ipcMain` listener and types**

At the top of `src/main/main.ts`, the existing import already has `ipcMain`. Add the type import:

```ts
import type { SendConfirmRequest, SendConfirmResponse } from "../shared/types.js";
```

- [ ] **Step 2: Create `confirmSend` factory function**

Add this function before `createWindow()` (after the `splitRatio` variable declaration around line 30):

```ts
function createConfirmSend(win: BrowserWindow): (req: SendConfirmRequest) => Promise<SendConfirmResponse> {
  return (request) =>
    new Promise((resolve) => {
      win.webContents.send("send:confirm-request", request);
      const handler = (_event: Electron.IpcMainEvent, response: SendConfirmResponse) => {
        if (response.requestId === request.requestId) {
          ipcMain.removeListener("send:confirm-response", handler);
          resolve(response);
        }
      };
      ipcMain.on("send:confirm-response", handler);
    });
}
```

- [ ] **Step 3: Pass `confirmSend` to `AgentRuntime` constructor**

Change the line that creates `agentRuntime` (currently line 172):

From:
```ts
agentRuntime = new AgentRuntime(mainWindow, bridge, db);
```

To:
```ts
agentRuntime = new AgentRuntime(mainWindow, bridge, db, createConfirmSend(mainWindow));
```

- [ ] **Step 4: Verify build**

Run: `cd /Users/kennethkwok/Documents/isbim/whatsapp_bot/pi-version && npx tsc --noEmit`
Expected: Error in `agent-runtime.ts` because constructor doesn't accept 4th param yet (expected, fixed in Task 4)

- [ ] **Step 5: Commit**

```bash
git add src/main/main.ts
git commit -m "feat: create confirmSend IPC handler in main process"
```

---

### Task 4: Update AgentRuntime to Forward Callback

**Files:**
- Modify: `src/main/agent-runtime.ts:24-49`

- [ ] **Step 1: Add `confirmSend` parameter and type import**

Add to the imports at the top:

```ts
import type { AgentEventPayload, ToolPermission, Attachment, SendConfirmRequest, SendConfirmResponse } from "../shared/types.js";
```

- [ ] **Step 2: Update constructor signature and pass to tools**

Change the constructor to accept the 4th parameter and forward it:

```ts
constructor(
  win: BrowserWindow,
  bridge: WhatsAppBridge,
  db: Database,
  confirmSend: (req: SendConfirmRequest) => Promise<SendConfirmResponse>,
) {
  this.win = win;
  this.db = db;

  const model = getModel("xiaomi", "mimo-v2.5");
  this.modelName = model.name;
  this.allTools = createWhatsAppTools(bridge, db, () => this.pendingAttachments, confirmSend);

  const disabledTools = db.getDisabledTools();
  const enabledTools = this.allTools.filter((t) => !disabledTools.includes(t.name));

  this.agent = new Agent({
    initialState: {
      systemPrompt: SYSTEM_PROMPT,
      model,
      tools: enabledTools,
    },
  });

  this.subscribeToEvents();
}
```

- [ ] **Step 3: Verify build**

Run: `cd /Users/kennethkwok/Documents/isbim/whatsapp_bot/pi-version && npx tsc --noEmit`
Expected: Error in `tools.ts` because `createWhatsAppTools` doesn't accept 4th param yet (expected, fixed in Task 5)

- [ ] **Step 4: Commit**

```bash
git add src/main/agent-runtime.ts
git commit -m "feat: forward confirmSend callback through AgentRuntime"
```

---

### Task 5: Update Tools to Gate Sends Behind Confirmation

**Files:**
- Modify: `src/main/tools.ts:1-168`

- [ ] **Step 1: Update imports and function signature**

Add type import at the top:

```ts
import type { Attachment, SendConfirmRequest, SendConfirmResponse } from "../shared/types.js";
```

Update the `createWhatsAppTools` function signature:

```ts
export function createWhatsAppTools(
  bridge: WhatsAppBridge,
  db: Database,
  getAttachments: AttachmentStore,
  confirmSend: (req: SendConfirmRequest) => Promise<SendConfirmResponse>,
): AgentTool<any>[] {
```

- [ ] **Step 2: Rewrite `sendMessageTool.execute` with confirmation flow**

Replace the entire `execute` method of `sendMessageTool`:

```ts
    async execute(_toolCallId, { contact, message }) {
      const target = await resolveContact(contact);
      if (!target) return errorResult(`No contact found matching "${contact}"`);
      const { id: targetId, name: targetName } = target;

      const attachments = getAttachments();
      const hasAttachments = attachments.some((a) => a.mimeType.startsWith("image/") && a.filePath);

      const response = await confirmSend({
        requestId: `confirm-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        contactName: targetName,
        contactId: targetId,
        message,
        hasAttachments,
      });

      if (!response.confirmed) {
        return textResult({ status: "cancelled", reason: "User cancelled the send" });
      }

      const finalMessage = response.editedMessage ?? message;

      try {
        const results: Array<{ type: string; status: string; messageId?: string }> = [];

        for (const att of attachments) {
          if (!att.mimeType.startsWith("image/") || !att.filePath) continue;
          try {
            const imgMsg = await bridge.sendImage(targetId, att.filePath, att.mimeType, finalMessage);
            db.insertMessage(imgMsg);
            results.push({ type: "image", status: "ok", messageId: imgMsg.wa_msg_id });
          } catch (err) {
            results.push({ type: "image", status: "error" });
          }
        }

        if (results.length === 0) {
          const msg = await bridge.sendMessage(targetId, finalMessage);
          db.insertMessage(msg);
          results.push({ type: "text", status: "ok", messageId: msg.wa_msg_id });
        }

        await bridge.openChat(targetId);
        return textResult({ status: "ok", to: targetName, results });
      } catch (err) {
        return errorResult(`Failed to send message: ${(err as Error).message}`);
      }
    },
```

- [ ] **Step 3: Verify build**

Run: `cd /Users/kennethkwok/Documents/isbim/whatsapp_bot/pi-version && npx tsc --noEmit`
Expected: No errors (full chain now connected)

- [ ] **Step 4: Commit**

```bash
git add src/main/tools.ts
git commit -m "feat: gate send_message behind user confirmation with editable message"
```

---

### Task 6: Create SendConfirmCard Component

**Files:**
- Create: `src/renderer/components/SendConfirmCard.tsx`

- [ ] **Step 1: Create the component file**

Create `src/renderer/components/SendConfirmCard.tsx`:

```tsx
import { useState, useEffect, useRef } from "react";
import type { SendConfirmRequest } from "../../shared/types";

interface SendConfirmCardProps {
  request: SendConfirmRequest;
  onConfirm: (editedMessage: string) => void;
  onCancel: () => void;
}

export function SendConfirmCard({ request, onConfirm, onCancel }: SendConfirmCardProps) {
  const [message, setMessage] = useState(request.message);
  const textareaRef = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    setMessage(request.message);
  }, [request]);

  useEffect(() => {
    if (textareaRef.current) {
      textareaRef.current.focus();
      textareaRef.current.setSelectionRange(message.length, message.length);
    }
  }, []);

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      onConfirm(message);
    }
    if (e.key === "Escape") {
      onCancel();
    }
  };

  return (
    <div className="send-confirm-card">
      <div className="send-confirm-header">
        <span className="send-confirm-label">確認發送</span>
        <span className="send-confirm-recipient">{request.contactName}</span>
        {request.hasAttachments && <span className="send-confirm-attachment-badge">+ 附件</span>}
      </div>
      <textarea
        ref={textareaRef}
        className="send-confirm-textarea"
        value={message}
        onChange={(e) => setMessage(e.target.value)}
        onKeyDown={handleKeyDown}
        rows={Math.min(Math.max(message.split("\n").length, 2), 8)}
      />
      <div className="send-confirm-actions">
        <button className="send-confirm-cancel" onClick={onCancel}>取消</button>
        <button className="send-confirm-submit" onClick={() => onConfirm(message)} disabled={!message.trim()}>
          確認發送
        </button>
      </div>
    </div>
  );
}
```

- [ ] **Step 2: Verify build**

Run: `cd /Users/kennethkwok/Documents/isbim/whatsapp_bot/pi-version && npx tsc --noEmit`
Expected: No errors

- [ ] **Step 3: Commit**

```bash
git add src/renderer/components/SendConfirmCard.tsx
git commit -m "feat: add SendConfirmCard component with editable textarea"
```

---

### Task 7: Integrate Card into App.tsx

**Files:**
- Modify: `src/renderer/App.tsx:1-256`

- [ ] **Step 1: Add imports**

Add to the existing imports at the top of `App.tsx`:

```tsx
import { SendConfirmCard } from "./components/SendConfirmCard";
```

Add `SendConfirmRequest` to the type import from `../shared/types`:

```tsx
import type {
  WhatsAppStatus,
  NewMessagePayload,
  AgentEventPayload,
  AgentReadyPayload,
  WhatsAppStatusPayload,
  ChatSession,
  ChatMessage,
  Attachment,
  SendConfirmRequest,
} from "../shared/types";
```

- [ ] **Step 2: Add pending confirmation state**

Inside the `App` function, after the `dragCounter` ref, add:

```tsx
const [pendingConfirm, setPendingConfirm] = useState<SendConfirmRequest | null>(null);
```

- [ ] **Step 3: Add IPC listener for confirmation requests**

Inside the `useEffect` that sets up IPC listeners (the one with `unsubs`), add a new listener to the `unsubs` array:

```tsx
      window.electronAPI.onSendConfirmRequest((payload) => {
        setPendingConfirm(payload as SendConfirmRequest);
      }),
```

- [ ] **Step 4: Add confirm/cancel handlers**

After the `handleSend` callback, add:

```tsx
  const handleConfirm = useCallback((editedMessage: string) => {
    if (!pendingConfirm) return;
    window.electronAPI.respondSendConfirm({
      requestId: pendingConfirm.requestId,
      confirmed: true,
      editedMessage,
    });
    setPendingConfirm(null);
  }, [pendingConfirm]);

  const handleCancelConfirm = useCallback(() => {
    if (!pendingConfirm) return;
    window.electronAPI.respondSendConfirm({
      requestId: pendingConfirm.requestId,
      confirmed: false,
    });
    setPendingConfirm(null);
  }, [pendingConfirm]);
```

- [ ] **Step 5: Render confirmation card above InputBar**

In the JSX, insert the `SendConfirmCard` between `MessageList` and `InputBar`:

```tsx
        <MessageList
          messages={agentUi.messages}
          streamingText={agentUi.streamingText}
          notification={notification}
          onDismissNotification={() => setNotification(null)}
        />
        {pendingConfirm && (
          <SendConfirmCard
            request={pendingConfirm}
            onConfirm={handleConfirm}
            onCancel={handleCancelConfirm}
          />
        )}
        <InputBar
          disabled={agentUi.isProcessing || waStatus !== "ready"}
          attachments={attachments}
          onSend={handleSend}
          onAddFiles={addFiles}
          onRemoveAttachment={(i) => setAttachments((prev) => prev.filter((_, idx) => idx !== i))}
        />
```

- [ ] **Step 6: Verify build**

Run: `cd /Users/kennethkwok/Documents/isbim/whatsapp_bot/pi-version && npx tsc --noEmit`
Expected: No errors

- [ ] **Step 7: Commit**

```bash
git add src/renderer/App.tsx
git commit -m "feat: integrate SendConfirmCard into chat panel"
```

---

### Task 8: Add CSS Styles for Confirmation Card

**Files:**
- Modify: `src/renderer/App.css` (append at end)

- [ ] **Step 1: Add confirmation card styles**

Append the following to the end of `src/renderer/App.css`:

```css
/* ===== Send Confirmation Card ===== */
.send-confirm-card {
  margin: 0 16px 8px;
  padding: 14px;
  background: #fff;
  border: 1px solid #3b82f6;
  border-radius: 12px;
  box-shadow: 0 4px 12px rgba(59, 130, 246, 0.12);
  animation: slideUp 0.2s cubic-bezier(0.4, 0, 0.2, 1);
}
.send-confirm-header {
  display: flex;
  align-items: center;
  gap: 8px;
  margin-bottom: 10px;
}
.send-confirm-label {
  font-size: 12px;
  font-weight: 600;
  color: #3b82f6;
}
.send-confirm-recipient {
  font-size: 13px;
  font-weight: 600;
  color: #1e293b;
}
.send-confirm-attachment-badge {
  font-size: 11px;
  color: #059669;
  background: #ecfdf5;
  padding: 2px 8px;
  border-radius: 10px;
  font-weight: 500;
}
.send-confirm-textarea {
  width: 100%;
  padding: 10px 12px;
  border: 1px solid #d1d5db;
  border-radius: 8px;
  font-size: 13px;
  font-family: inherit;
  line-height: 1.5;
  resize: vertical;
  outline: none;
  min-height: 60px;
  max-height: 200px;
}
.send-confirm-textarea:focus {
  border-color: #3b82f6;
  box-shadow: 0 0 0 2px rgba(59, 130, 246, 0.1);
}
.send-confirm-actions {
  display: flex;
  justify-content: flex-end;
  gap: 8px;
  margin-top: 10px;
}
.send-confirm-cancel {
  padding: 6px 16px;
  border: 1px solid #d1d5db;
  border-radius: 6px;
  background: #fff;
  color: #64748b;
  font-size: 12px;
  font-weight: 500;
  cursor: pointer;
}
.send-confirm-cancel:hover { background: #f1f5f9; color: #334155; }
.send-confirm-submit {
  padding: 6px 16px;
  border: none;
  border-radius: 6px;
  background: #3b82f6;
  color: #fff;
  font-size: 12px;
  font-weight: 500;
  cursor: pointer;
}
.send-confirm-submit:hover:not(:disabled) { background: #2563eb; }
.send-confirm-submit:disabled { background: #94a3b8; cursor: default; }
```

- [ ] **Step 2: Verify the app builds and runs**

Run: `cd /Users/kennethkwok/Documents/isbim/whatsapp_bot/pi-version && npm run build`
Expected: Build succeeds with no errors

- [ ] **Step 3: Commit**

```bash
git add src/renderer/App.css
git commit -m "feat: add styles for send confirmation card"
```

---

### Task 9: Manual Verification

- [ ] **Step 1: Start the app**

Run: `cd /Users/kennethkwok/Documents/isbim/whatsapp_bot/pi-version && npm run dev`

- [ ] **Step 2: Test the confirmation flow**

1. Wait for WhatsApp to authenticate
2. Send a prompt like "send hello to [contact name]"
3. Verify: a confirmation card appears above the InputBar showing:
   - "確認發送" label + contact name
   - Editable textarea pre-filled with "hello"
   - Cancel and confirm buttons
4. Edit the message text in the textarea
5. Click "確認發送"
6. Verify: message is sent with the edited content
7. Verify: WhatsApp Web switches to the recipient's chat

- [ ] **Step 3: Test cancellation**

1. Send another prompt to trigger a send
2. When confirmation card appears, click "取消"
3. Verify: the agent receives a "cancelled" status and no message is sent

- [ ] **Step 4: Test keyboard shortcuts**

1. Trigger another send
2. Press Enter (without Shift) in the textarea -> should confirm
3. Trigger another send
4. Press Escape -> should cancel
