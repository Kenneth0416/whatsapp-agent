import { useEffect, useRef } from "react";
import type { ChatMessage, ToolCallInfo, NewMessagePayload } from "../../shared/types";

interface MessageListProps {
  messages: ChatMessage[];
  toolCalls: Map<string, ToolCallInfo>;
  streamingText: string | null;
  notification: NewMessagePayload | null;
  onDismissNotification: () => void;
}

export function MessageList({ messages, toolCalls, streamingText, notification, onDismissNotification }: MessageListProps) {
  const bottomRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages, streamingText]);

  return (
    <div className="message-list">
      {notification && (
        <div className="notification" onClick={onDismissNotification}>
          <span className="notification-sender">{notification.sender_name || "Unknown"}</span>
          <span className="notification-content">{notification.content}</span>
          <span className="notification-dismiss">✕</span>
        </div>
      )}

      {messages.map((msg) => (
        <div key={msg.id} className={`bubble ${msg.role}`}>
          <div className="bubble-content">{msg.content}</div>
          <div className="bubble-time">{new Date(msg.timestamp).toLocaleTimeString()}</div>
        </div>
      ))}

      {Array.from(toolCalls.values())
        .filter((tc) => tc.status === "running")
        .map((tc) => (
          <div key={tc.id} className="tool-badge">
            <span className="tool-spinner">⟳</span> {tc.toolName}
          </div>
        ))}

      {streamingText && (
        <div className="bubble assistant streaming">
          <div className="bubble-content">{streamingText}</div>
        </div>
      )}

      <div ref={bottomRef} />
    </div>
  );
}
