import { useState, useEffect, useRef } from "react";
import type { SendConfirmRequest, AttachmentInfo } from "../../shared/types";

interface SendConfirmCardProps {
  request: SendConfirmRequest;
  onConfirm: (editedMessage: string) => void;
  onCancel: () => void;
}

function fileIcon(mimeType: string): string {
  if (mimeType.startsWith("video/")) return "\u{1F3AC}";
  if (mimeType.startsWith("audio/")) return "\u{1F3B5}";
  if (mimeType === "application/pdf") return "\u{1F4D1}";
  if (mimeType.includes("spreadsheet") || mimeType.includes("excel")) return "\u{1F4CA}";
  if (mimeType.includes("presentation") || mimeType.includes("powerpoint")) return "\u{1F4CA}";
  if (mimeType.includes("word") || mimeType.includes("document")) return "\u{1F4DD}";
  return "\u{1F4CE}";
}

function fileExt(name: string): string {
  const ext = name.split(".").pop();
  return ext && ext !== name ? ext.toUpperCase() : "FILE";
}

function AttachmentPreview({ att }: { att: AttachmentInfo }) {
  if (att.mimeType.startsWith("image/") && att.previewDataUrl) {
    return (
      <div className="send-confirm-img-wrap">
        <img className="send-confirm-img" src={att.previewDataUrl} alt={att.name} />
        <span className="send-confirm-img-name">{att.name}</span>
      </div>
    );
  }
  return (
    <span className="send-confirm-file-tag">
      <span className="send-confirm-file-icon">{fileIcon(att.mimeType)}</span>
      <span className="send-confirm-file-name">{att.name}</span>
      <span className="send-confirm-file-ext">{fileExt(att.name)}</span>
    </span>
  );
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
      </div>
      {request.attachments.length > 0 && (
        <div className="send-confirm-attachments">
          {request.attachments.map((att, i) => (
            <AttachmentPreview key={i} att={att} />
          ))}
        </div>
      )}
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
