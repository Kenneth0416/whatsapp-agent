import { useState, useEffect, useCallback } from "react";
import { Header } from "./components/Header";
import { MessageList } from "./components/MessageList";
import { InputBar } from "./components/InputBar";
import { ResizeHandle } from "./components/ResizeHandle";
import type { WhatsAppStatus, ChatMessage, ToolCallInfo, NewMessagePayload, AgentEventPayload, AgentReadyPayload, WhatsAppStatusPayload } from "../shared/types";

export function App() {
  const [modelName, setModelName] = useState<string | null>(null);
  const [waStatus, setWaStatus] = useState<WhatsAppStatus>("authenticating");
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [toolCalls, setToolCalls] = useState<Map<string, ToolCallInfo>>(new Map());
  const [streamingText, setStreamingText] = useState<string | null>(null);
  const [isProcessing, setIsProcessing] = useState(false);
  const [notification, setNotification] = useState<NewMessagePayload | null>(null);

  useEffect(() => {
    const unsubs = [
      window.electronAPI.onAgentReady((payload) => {
        const p = payload as AgentReadyPayload;
        setModelName(p.model);
      }),
      window.electronAPI.onWhatsAppStatus((payload) => {
        const p = payload as WhatsAppStatusPayload;
        setWaStatus(p.status);
      }),
      window.electronAPI.onAgentEvent((payload) => {
        const event = payload as AgentEventPayload;
        switch (event.type) {
          case "message_start":
            setIsProcessing(true);
            setStreamingText("");
            break;
          case "message_update":
            if (event.text != null) setStreamingText(event.text);
            break;
          case "message_end":
            setStreamingText(null);
            if (event.chatMessage) {
              setMessages((prev) => [...prev, event.chatMessage!]);
            }
            break;
          case "tool_start":
            if (event.toolCall) {
              setToolCalls((prev) => new Map(prev).set(event.toolCall!.id, event.toolCall!));
            }
            break;
          case "tool_end":
            if (event.toolCall) {
              setToolCalls((prev) => {
                const next = new Map(prev);
                next.delete(event.toolCall!.id);
                return next;
              });
            }
            break;
          case "agent_end":
            setIsProcessing(false);
            break;
        }
      }),
      window.electronAPI.onNewMessage((payload) => {
        setNotification(payload as NewMessagePayload);
      }),
      window.electronAPI.onAgentError((payload) => {
        const p = payload as { message: string };
        setMessages((prev) => [
          ...prev,
          { id: `error-${Date.now()}`, role: "assistant", content: `Error: ${p.message}`, timestamp: Date.now() },
        ]);
        setIsProcessing(false);
      }),
    ];

    return () => unsubs.forEach((unsub) => unsub());
  }, []);

  const handleSend = useCallback((text: string) => {
    const userMsg: ChatMessage = {
      id: `user-${Date.now()}`,
      role: "user",
      content: text,
      timestamp: Date.now(),
    };
    setMessages((prev) => [...prev, userMsg]);
    setIsProcessing(true);
    window.electronAPI.sendPrompt(text);
  }, []);

  return (
    <div className="app">
      <ResizeHandle />
      <Header modelName={modelName} waStatus={waStatus} />
      <MessageList
        messages={messages}
        toolCalls={toolCalls}
        streamingText={streamingText}
        notification={notification}
        onDismissNotification={() => setNotification(null)}
      />
      <InputBar disabled={isProcessing || waStatus !== "ready"} onSend={handleSend} />
    </div>
  );
}
