import { useState, useRef } from "react";

interface InputBarProps {
  disabled: boolean;
  onSend: (text: string) => void;
}

export function InputBar({ disabled, onSend }: InputBarProps) {
  const [text, setText] = useState("");
  const inputRef = useRef<HTMLInputElement>(null);

  function handleSend() {
    const trimmed = text.trim();
    if (!trimmed || disabled) return;
    onSend(trimmed);
    setText("");
    inputRef.current?.focus();
  }

  return (
    <div className="input-bar">
      <input
        ref={inputRef}
        className="input-field"
        placeholder={disabled ? "Waiting..." : "Message the agent..."}
        value={text}
        disabled={disabled}
        onChange={(e) => setText(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Enter" && !e.shiftKey) {
            e.preventDefault();
            handleSend();
          }
        }}
      />
      <button className="send-button" disabled={disabled || !text.trim()} onClick={handleSend}>
        ↑
      </button>
    </div>
  );
}
