import { useState, useEffect, useCallback, useRef } from "react";
import { Header } from "./components/Header";
import { MessageList } from "./components/MessageList";
import { InputBar } from "./components/InputBar";
import { ResizeHandle } from "./components/ResizeHandle";
import { Sidebar } from "./components/Sidebar";
import { SettingsPanel } from "./components/SettingsPanel";
import { SendConfirmCard } from "./components/SendConfirmCard";
import {
  appendErrorMessage,
  appendUserMessage,
  applyAgentEvent,
  createInitialAgentUiState,
} from "./agent-events";
import { parseCommandInput, COMMANDS } from "./commands";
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

function generateId(): string {
  return `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

function fileToAttachment(file: File): Attachment {
  return {
    filePath: window.electronAPI.getPathForFile(file),
    mimeType: file.type || "application/octet-stream",
    name: file.name,
    previewUrl: file.type.startsWith("image/") ? URL.createObjectURL(file) : undefined,
  };
}

function buildHelpText(): string {
  return "Available commands:\n" + COMMANDS.map((c) =>
    `  /${c.name}${c.args ? " " + c.args : ""}  —  ${c.description}`
  ).join("\n");
}

export function App() {
  const [modelName, setModelName] = useState<string | null>(null);
  const [waStatus, setWaStatus] = useState<WhatsAppStatus>("authenticating");
  const [agentUi, setAgentUi] = useState(createInitialAgentUiState);
  const [notification, setNotification] = useState<NewMessagePayload | null>(null);

  const [sessions, setSessions] = useState<ChatSession[]>([]);
  const [activeSessionId, setActiveSessionId] = useState<string | null>(null);
  const [sidebarCollapsed, setSidebarCollapsed] = useState(true);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [chatCollapsed, setChatCollapsed] = useState(false);

  const [attachments, setAttachments] = useState<Attachment[]>([]);
  const [dragging, setDragging] = useState(false);
  const dragCounter = useRef(0);
  const [pendingConfirm, setPendingConfirm] = useState<SendConfirmRequest | null>(null);

  const activeSessionRef = useRef(activeSessionId);
  activeSessionRef.current = activeSessionId;

  // The session a dispatched prompt belongs to. Agent events are persisted
  // against THIS, not the currently-visible session, so switching chats while a
  // response is still streaming still saves the reply to the chat that asked.
  const promptSessionRef = useRef<string | null>(null);

  // Load sessions on mount
  useEffect(() => {
    (async () => {
      const list = await window.electronAPI.listSessions();
      setSessions(list);
      const lastId = await window.electronAPI.getLastSessionId();
      if (lastId) await loadSession(lastId);
    })();
  }, []);

  // IPC listeners
  useEffect(() => {
    const unsubs = [
      window.electronAPI.onAgentReady((payload) => {
        setModelName((payload as AgentReadyPayload).model);
        // The agent is created after WhatsApp auth — well after the renderer
        // restored the active session on mount. Re-assert it so the model's
        // context matches the transcript the UI is showing.
        window.electronAPI.setAgentSession(activeSessionRef.current);
      }),
      window.electronAPI.onWhatsAppStatus((payload) => {
        setWaStatus((payload as WhatsAppStatusPayload).status);
      }),
      window.electronAPI.onAgentEvent((payload) => {
        const event = payload as AgentEventPayload;
        setAgentUi((prev) => {
          const result = applyAgentEvent(prev, event);
          // Persist assistant/tool messages from INSIDE the updater. A state-updater runs
          // during React's render phase, not synchronously when setAgentUi() is called, so
          // reading result.messagesToSave after this call always saw the pre-update value
          // ([]) and silently dropped every AI reply (only user messages, saved directly in
          // handleSend, survived a restart). Saves are keyed by a stable message id
          // (INSERT OR REPLACE), so a StrictMode double-invocation is idempotent.
          const sid = promptSessionRef.current;
          if (sid && result.messagesToSave.length > 0) {
            for (const msg of result.messagesToSave) {
              window.electronAPI.saveMessage({ ...msg, session_id: sid });
            }
          }
          return result.state;
        });
      }),
      window.electronAPI.onNewMessage((payload) => {
        setNotification(payload as NewMessagePayload);
      }),
      window.electronAPI.onSendConfirmRequest((payload) => {
        setPendingConfirm(payload as SendConfirmRequest);
      }),
      window.electronAPI.onAgentError((payload) => {
        const p = payload as { message: string };
        setAgentUi((prev) => appendErrorMessage(prev, `Error: ${p.message}`));
      }),
    ];
    return () => unsubs.forEach((unsub) => unsub());
  }, []);

  async function loadSession(sessionId: string) {
    const msgs = await window.electronAPI.getSessionMessages(sessionId);
    const chatMessages: ChatMessage[] = msgs.map((m) => ({
      id: m.id, role: m.role, content: m.content, kind: m.kind, timestamp: m.timestamp,
    }));
    setActiveSessionId(sessionId);
    activeSessionRef.current = sessionId;
    setAgentUi({ messages: chatMessages, toolCalls: new Map(), streamingText: null, isProcessing: false });
    // Switch the agent's LLM context to this session so the model remembers
    // the conversation the user just opened (no-op until the agent exists).
    window.electronAPI.setAgentSession(sessionId);
  }

  async function handleNewChat() {
    const id = generateId();
    const session = await window.electronAPI.createSession(id, "New Chat");
    setSessions((prev) => [session, ...prev]);
    setActiveSessionId(id);
    activeSessionRef.current = id;
    setAgentUi(createInitialAgentUiState());
    setAttachments([]);
    // Fresh chat → clear the agent's context (the new session has no history).
    window.electronAPI.setAgentSession(id);
  }

  async function handleSelectSession(id: string) {
    if (id === activeSessionId) return;
    setAttachments([]);
    await loadSession(id);
  }

  async function handleDeleteSession(id: string) {
    await window.electronAPI.deleteSession(id);
    setSessions((prev) => prev.filter((s) => s.id !== id));
    if (id === activeSessionId) {
      setActiveSessionId(null);
      activeSessionRef.current = null;
      setAgentUi(createInitialAgentUiState());
      setAttachments([]);
      window.electronAPI.setAgentSession(null);
    }
  }

  // --- Attachment handling ---

  function addFiles(files: FileList) {
    const newAtts: Attachment[] = [];
    for (const file of Array.from(files)) {
      newAtts.push(fileToAttachment(file));
    }
    if (newAtts.length > 0) setAttachments((prev) => [...prev, ...newAtts]);
  }

  function handleDragEnter(e: React.DragEvent) {
    e.preventDefault();
    dragCounter.current++;
    if (dragCounter.current === 1) setDragging(true);
  }

  function handleDragLeave(e: React.DragEvent) {
    e.preventDefault();
    dragCounter.current--;
    if (dragCounter.current === 0) setDragging(false);
  }

  function handleDragOver(e: React.DragEvent) {
    e.preventDefault();
  }

  function handleDrop(e: React.DragEvent) {
    e.preventDefault();
    dragCounter.current = 0;
    setDragging(false);
    if (e.dataTransfer.files.length > 0) {
      addFiles(e.dataTransfer.files);
    }
  }

  const handleSend = useCallback(async (text: string, atts?: Attachment[]) => {
    // --- Slash command handling ---
    const parsed = parseCommandInput(text);
    if (parsed) {
      const { command, rawArgs } = parsed;

      // Client-side: /help
      if (command.name === "help") {
        setAgentUi((prev) => ({
          ...prev,
          messages: [
            ...prev.messages,
            { id: `sys-${Date.now()}`, role: "assistant", content: buildHelpText(), timestamp: Date.now() },
          ],
        }));
        return;
      }

      // Client-side: /status
      if (command.name === "status") {
        const label = waStatus === "ready" ? "WhatsApp is connected and ready."
          : waStatus === "authenticating" ? "WhatsApp is authenticating..."
          : waStatus === "qr" ? "Waiting for QR code scan..."
          : `WhatsApp status: ${waStatus}`;
        setAgentUi((prev) => ({
          ...prev,
          messages: [
            ...prev.messages,
            { id: `sys-${Date.now()}`, role: "assistant", content: label, timestamp: Date.now() },
          ],
        }));
        return;
      }

      // Client-side: /clear
      if (command.name === "clear") {
        await handleNewChat();
        return;
      }

      // Agent command — build the prompt but display the raw /command in the bubble
      if (command.buildPrompt) {
        const prompt = command.buildPrompt(rawArgs);
        let sessionId = activeSessionRef.current;
        const title = text.length > 30 ? text.slice(0, 30) + "..." : text;

        if (!sessionId) {
          const id = generateId();
          const session = await window.electronAPI.createSession(id, title);
          setSessions((prev) => [session, ...prev]);
          setActiveSessionId(id);
          activeSessionRef.current = id;
          sessionId = id;
        }

        const userMsg: ChatMessage = {
          id: `user-${Date.now()}`, role: "user", content: text, timestamp: Date.now(), attachments: atts,
        };
        await window.electronAPI.saveMessage({ ...userMsg, session_id: sessionId, kind: "text", attachments: undefined });

        const sid = sessionId;
        setSessions((prev) => {
          const current = prev.find((s) => s.id === sid);
          if (current && current.title === "New Chat") {
            window.electronAPI.renameSession(sid, title);
            return prev
              .map((s) => s.id === sid ? { ...s, title, updated_at: Date.now() } : s)
              .sort((a, b) => b.updated_at - a.updated_at);
          }
          return prev
            .map((s) => s.id === sid ? { ...s, updated_at: Date.now() } : s)
            .sort((a, b) => b.updated_at - a.updated_at);
        });

        setAgentUi((prev) => appendUserMessage(prev, text, undefined, atts));
        setAttachments([]);
        const ipcAtts = atts?.map(({ filePath, mimeType, name }) => ({ filePath, mimeType, name }));
        promptSessionRef.current = sessionId;
        window.electronAPI.sendPrompt(prompt, ipcAtts);
        return;
      }
    }

    // --- Normal message flow (unchanged) ---
    let sessionId = activeSessionRef.current;
    const title = text.length > 30 ? text.slice(0, 30) + "..." : text;

    if (!sessionId) {
      const id = generateId();
      const session = await window.electronAPI.createSession(id, title);
      setSessions((prev) => [session, ...prev]);
      setActiveSessionId(id);
      activeSessionRef.current = id;
      sessionId = id;
      // Brand-new session → start the agent from a clean context.
      window.electronAPI.setAgentSession(id);
    }

    const userMsg: ChatMessage = {
      id: `user-${Date.now()}`, role: "user", content: text, timestamp: Date.now(), attachments: atts,
    };
    await window.electronAPI.saveMessage({ ...userMsg, session_id: sessionId, kind: "text", attachments: undefined });

    const sid = sessionId;
    setSessions((prev) => {
      const current = prev.find((s) => s.id === sid);
      if (current && current.title === "New Chat") {
        window.electronAPI.renameSession(sid, title);
        return prev
          .map((s) => s.id === sid ? { ...s, title, updated_at: Date.now() } : s)
          .sort((a, b) => b.updated_at - a.updated_at);
      }
      return prev
        .map((s) => s.id === sid ? { ...s, updated_at: Date.now() } : s)
        .sort((a, b) => b.updated_at - a.updated_at);
    });

    setAgentUi((prev) => appendUserMessage(prev, text, undefined, atts));
    setAttachments([]);
    const ipcAtts = atts?.map(({ filePath, mimeType, name }) => ({ filePath, mimeType, name }));
    promptSessionRef.current = sessionId;
    window.electronAPI.sendPrompt(text, ipcAtts);
  }, [waStatus]);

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

  // Update layout when chat collapses/expands
  useEffect(() => {
    window.electronAPI.setChatCollapsed(chatCollapsed);
  }, [chatCollapsed]);

  return (
    <>
    <div className="app">
      <ResizeHandle />
      <Sidebar
        sessions={sessions}
        activeSessionId={activeSessionId}
        collapsed={sidebarCollapsed}
        onToggle={() => setSidebarCollapsed(!sidebarCollapsed)}
        onSelectSession={handleSelectSession}
        onNewChat={handleNewChat}
        onDeleteSession={handleDeleteSession}
        onOpenSettings={() => setSettingsOpen(true)}
      />
      <div
        className={`chat-panel${chatCollapsed ? ' collapsed' : ''}${dragging ? ' drop-active' : ''}`}
        onDragEnter={handleDragEnter}
        onDragLeave={handleDragLeave}
        onDragOver={handleDragOver}
        onDrop={handleDrop}
      >
        {dragging && (
          <div className="drop-overlay">
            <div className="drop-overlay-content">
              <div className="drop-icon">📎</div>
              <div className="drop-text">Drop images here</div>
            </div>
          </div>
        )}
        <Header modelName={modelName} waStatus={waStatus} sidebarCollapsed={sidebarCollapsed} onToggleSidebar={() => setSidebarCollapsed(!sidebarCollapsed)} onCollapseChat={() => setChatCollapsed(true)} />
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
      </div>
      <SettingsPanel open={settingsOpen} onClose={() => setSettingsOpen(false)} />
    </div>
    {/* Expand bar — sibling of .app so its position:fixed stays viewport-relative;
        a transform on .app would otherwise reparent fixed descendants. */}
    {chatCollapsed && (
      <div
        className="chat-collapse-bar"
        onClick={() => setChatCollapsed(false)}
        title="展开 AI 面板"
      >
        <span className="chat-collapse-bar-chevron">‹</span>
      </div>
    )}
    </>
  );
}
