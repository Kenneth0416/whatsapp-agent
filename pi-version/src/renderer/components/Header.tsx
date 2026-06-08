import type { WhatsAppStatus } from "../../shared/types";

interface HeaderProps {
  modelName: string | null;
  waStatus: WhatsAppStatus;
}

const STATUS_LABELS: Record<WhatsAppStatus, string> = {
  authenticating: "Scan QR Code",
  authenticated: "Connected",
  syncing: "Syncing...",
  ready: "Ready",
  crashed: "Disconnected",
};

const STATUS_COLORS: Record<WhatsAppStatus, string> = {
  authenticating: "#f59e0b",
  authenticated: "#22c55e",
  syncing: "#3b82f6",
  ready: "#22c55e",
  crashed: "#ef4444",
};

export function Header({ modelName, waStatus }: HeaderProps) {
  return (
    <div className="header">
      <div className="header-left">
        <div className="header-avatar">W</div>
        <div>
          <div className="header-title">WhatsApp Agent</div>
          <div className="header-subtitle">
            <span
              className="status-dot"
              style={{ backgroundColor: STATUS_COLORS[waStatus] }}
            />
            {modelName ? `${modelName} · ` : ""}
            {STATUS_LABELS[waStatus]}
          </div>
        </div>
      </div>
    </div>
  );
}
