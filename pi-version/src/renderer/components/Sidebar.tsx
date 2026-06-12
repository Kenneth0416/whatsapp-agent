import { useState } from "react";
import type { ChatSession } from "../../shared/types";

interface SidebarProps {
  sessions: ChatSession[];
  activeSessionId: string | null;
  collapsed: boolean;
  onToggle: () => void;
  onSelectSession: (id: string) => void;
  onNewChat: () => void;
  onDeleteSession: (id: string) => void;
  onOpenSettings: () => void;
}

export function Sidebar({
  sessions,
  activeSessionId,
  collapsed,
  onToggle,
  onSelectSession,
  onNewChat,
  onDeleteSession,
  onOpenSettings,
}: SidebarProps) {
  const [hoveredId, setHoveredId] = useState<string | null>(null);

  return (
    <div className={`sidebar${collapsed ? " collapsed" : ""}`}>
      <div className="sidebar-header">
        <button className="sidebar-toggle-btn" onClick={onToggle}>☰</button>
        <button className="sidebar-new-btn" onClick={onNewChat}>+ New Chat</button>
      </div>
      <div className="sidebar-list">
        {sessions.map((s) => (
          <div
            key={s.id}
            className={`sidebar-item${s.id === activeSessionId ? " active" : ""}`}
            onClick={() => onSelectSession(s.id)}
            onMouseEnter={() => setHoveredId(s.id)}
            onMouseLeave={() => setHoveredId(null)}
          >
            <span className="sidebar-item-title">{s.title}</span>
            <span className="sidebar-item-date">
              {new Date(s.updated_at).toLocaleDateString()}
            </span>
            {hoveredId === s.id && (
              <button
                className="sidebar-item-delete"
                onClick={(e) => { e.stopPropagation(); onDeleteSession(s.id); }}
              >
                ✕
              </button>
            )}
          </div>
        ))}
        {sessions.length === 0 && (
          <div className="sidebar-empty">No conversations yet</div>
        )}
      </div>
      <div className="sidebar-footer">
        <button className="sidebar-settings-btn" onClick={onOpenSettings}>
          <span className="sidebar-settings-icon">⚙</span>
          <span className="sidebar-settings-label">Settings</span>
        </button>
      </div>
    </div>
  );
}
