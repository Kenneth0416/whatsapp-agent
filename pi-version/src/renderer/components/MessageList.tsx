import { useEffect, useRef, useMemo, useCallback } from "react";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import type { ChatMessage, NewMessagePayload } from "../../shared/types";

interface MessageListProps {
  messages: ChatMessage[];
  streamingText: string | null;
  notification: NewMessagePayload | null;
  onDismissNotification: () => void;
}

function MarkdownContent({ content }: { content: string }) {
  const copyToClipboard = useCallback((text: string) => {
    navigator.clipboard.writeText(text);
  }, []);

  const components = useMemo(() => ({
    code({ className, children, ...props }: any) {
      const match = /language-(\w+)/.exec(className || "");
      const codeStr = String(children).replace(/\n$/, "");
      if (match || (typeof children === "string" && children.includes("\n"))) {
        return (
          <div className="code-block">
            <div className="code-block-header">
              <span className="code-lang">{match?.[1] || "code"}</span>
              <button className="code-copy" onClick={() => copyToClipboard(codeStr)}>Copy</button>
            </div>
            <pre><code className={className}>{children}</code></pre>
          </div>
        );
      }
      return <code className="inline-code" {...props}>{children}</code>;
    },
  }), [copyToClipboard]);

  return (
    <ReactMarkdown remarkPlugins={[remarkGfm]} components={components}>
      {content}
    </ReactMarkdown>
  );
}

export function MessageList({ messages, streamingText, notification, onDismissNotification }: MessageListProps) {
  const bottomRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages, streamingText]);

  const renderContent = (msg: ChatMessage) => {
    if (msg.role === "assistant" && msg.kind !== "tool") {
      return <MarkdownContent content={msg.content} />;
    }
    return msg.content;
  };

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
        <div key={msg.id} className={`bubble ${msg.role}${msg.kind === "tool" ? " tool" : ""}`}>
          {msg.attachments && msg.attachments.length > 0 && (
            <div className="bubble-images">
              {msg.attachments.map((att, i) => (
                <img key={i} src={att.previewUrl || (att.data ? `data:${att.mimeType};base64,${att.data}` : "")} alt={att.name} className="bubble-image" />
              ))}
            </div>
          )}
          <div className="bubble-content">{renderContent(msg)}</div>
          <div className="bubble-time">{new Date(msg.timestamp).toLocaleTimeString()}</div>
        </div>
      ))}

      {streamingText && (
        <div className="bubble assistant streaming">
          <div className="bubble-content">
            <MarkdownContent content={streamingText} />
          </div>
        </div>
      )}

      <div ref={bottomRef} />
    </div>
  );
}
