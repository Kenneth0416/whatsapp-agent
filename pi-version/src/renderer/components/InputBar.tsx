import { useState, useRef } from "react";
import type { Attachment } from "../../shared/types";
import type { SlashCommand } from "../commands";
import { filterCommands } from "../commands";
import { CommandMenu } from "./CommandMenu";

interface InputBarProps {
  disabled: boolean;
  attachments: Attachment[];
  onSend: (text: string, attachments?: Attachment[]) => void;
  onAddFiles: (files: FileList) => void;
  onRemoveAttachment: (index: number) => void;
}

const ACCEPTED = "image/png,image/jpeg,image/gif,image/webp,application/pdf,application/msword,application/vnd.openxmlformats-officedocument.wordprocessingml.document,application/vnd.ms-excel,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,application/vnd.ms-powerpoint,application/vnd.openxmlformats-officedocument.presentationml.presentation,text/plain,text/csv,application/zip,video/mp4,video/quicktime,audio/mpeg,audio/ogg";

export function InputBar({ disabled, attachments, onSend, onAddFiles, onRemoveAttachment }: InputBarProps) {
  const [text, setText] = useState("");
  const [menuOpen, setMenuOpen] = useState(false);
  const [selectedIndex, setSelectedIndex] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  const slashQuery = menuOpen && text.startsWith("/") ? text.slice(1).split(" ")[0] : "";
  const filtered = menuOpen ? filterCommands(slashQuery) : [];

  function handleSend() {
    const trimmed = text.trim();
    if ((!trimmed && attachments.length === 0) || disabled) return;
    setMenuOpen(false);
    onSend(trimmed || "(image)", attachments.length > 0 ? attachments : undefined);
    setText("");
    inputRef.current?.focus();
  }

  function handleChange(value: string) {
    setText(value);
    if (value === "/" || (value.startsWith("/") && !value.includes(" "))) {
      setMenuOpen(true);
      setSelectedIndex(0);
    } else if (!value.startsWith("/")) {
      setMenuOpen(false);
    }
  }

  function selectCommand(cmd: SlashCommand) {
    setText(`/${cmd.name} `);
    setMenuOpen(false);
    inputRef.current?.focus();
  }

  function handleKeyDown(e: React.KeyboardEvent) {
    if (menuOpen && filtered.length > 0) {
      if (e.key === "ArrowDown") {
        e.preventDefault();
        setSelectedIndex((prev) => (prev + 1) % filtered.length);
        return;
      }
      if (e.key === "ArrowUp") {
        e.preventDefault();
        setSelectedIndex((prev) => (prev - 1 + filtered.length) % filtered.length);
        return;
      }
      if (e.key === "Tab" || (e.key === "Enter" && !text.includes(" "))) {
        e.preventDefault();
        selectCommand(filtered[selectedIndex]);
        return;
      }
      if (e.key === "Escape") {
        e.preventDefault();
        setMenuOpen(false);
        return;
      }
    }
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      handleSend();
    }
  }

  const hasContent = text.trim() || attachments.length > 0;

  return (
    <div className="input-bar-wrapper">
      {menuOpen && filtered.length > 0 && (
        <CommandMenu commands={filtered} selectedIndex={selectedIndex} onSelect={selectCommand} />
      )}
      {attachments.length > 0 && (
        <div className="attachment-preview-row">
          {attachments.map((att, i) => (
            <div key={i} className="attachment-preview">
              {att.mimeType.startsWith("image/") ? (
                <img src={att.previewUrl || (att.data ? `data:${att.mimeType};base64,${att.data}` : "")} alt={att.name} />
              ) : (
                <div className="attachment-file-icon">
                  <span className="attachment-file-ext">{att.name.split(".").pop()?.toUpperCase() || "FILE"}</span>
                </div>
              )}
              <button className="attachment-remove" onClick={() => onRemoveAttachment(i)}>✕</button>
            </div>
          ))}
        </div>
      )}
      <div className="input-bar">
        <button
          className="attach-button"
          disabled={disabled}
          onClick={() => fileRef.current?.click()}
          title="Attach image"
        >
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
            <path d="M21.44 11.05l-9.19 9.19a6 6 0 01-8.49-8.49l9.19-9.19a4 4 0 015.66 5.66l-9.2 9.19a2 2 0 01-2.83-2.83l8.49-8.48" />
          </svg>
        </button>
        <input
          ref={fileRef}
          type="file"
          accept={ACCEPTED}
          multiple
          style={{ display: "none" }}
          onChange={(e) => { if (e.target.files) onAddFiles(e.target.files); e.target.value = ""; }}
        />
        <input
          ref={inputRef}
          className="input-field"
          placeholder={disabled ? "Waiting..." : "Message the agent..."}
          value={text}
          disabled={disabled}
          onChange={(e) => handleChange(e.target.value)}
          onKeyDown={handleKeyDown}
        />
        <button className="send-button" disabled={disabled || !hasContent} onClick={handleSend}>
          ↑
        </button>
      </div>
    </div>
  );
}
