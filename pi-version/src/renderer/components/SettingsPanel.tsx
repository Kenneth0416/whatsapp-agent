import { useState, useEffect } from "react";
import type { ToolPermission, PatSettings, PatProject } from "../../shared/types";

interface SettingsPanelProps {
  open: boolean;
  onClose: () => void;
}

// --- SVG Icons ---

const IconClose = () => (
  <svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round">
    <path d="M4 4l8 8M12 4l-8 8" />
  </svg>
);

const IconChevronRight = () => (
  <svg width="14" height="14" viewBox="0 0 14 14" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
    <path d="M5 3l4 4-4 4" />
  </svg>
);

const IconChevronDown = () => (
  <svg width="14" height="14" viewBox="0 0 14 14" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
    <path d="M3 5l4 4 4-4" />
  </svg>
);

const IconEye = () => (
  <svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.2" strokeLinecap="round" strokeLinejoin="round">
    <path d="M1 8s2.5-5 7-5 7 5 7 5-2.5 5-7 5-7-5-7-5z" />
    <circle cx="8" cy="8" r="2.5" />
  </svg>
);

const IconEyeOff = () => (
  <svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.2" strokeLinecap="round" strokeLinejoin="round">
    <path d="M1 1l14 14" />
    <path d="M6.5 6.5a2.5 2.5 0 0 0 3.5 3.5" />
    <path d="M1 8s2.5-5 7-5c1.1 0 2.1.3 3 .7" />
    <path d="M15 8s-1.3 2.5-3.7 3.8" />
  </svg>
);

const IconCheck = () => (
  <svg width="14" height="14" viewBox="0 0 14 14" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
    <path d="M3 7l3 3 5-5" />
  </svg>
);

const IconX = () => (
  <svg width="14" height="14" viewBox="0 0 14 14" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round">
    <path d="M4 4l6 6M10 4l-6 6" />
  </svg>
);

const IconAlert = () => (
  <svg width="14" height="14" viewBox="0 0 14 14" fill="none" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round">
    <path d="M7 1v7" />
    <circle cx="7" cy="11" r="0.5" fill="currentColor" />
  </svg>
);

const IconCode = () => (
  <svg width="15" height="15" viewBox="0 0 15 15" fill="none" stroke="currentColor" strokeWidth="1.2" strokeLinecap="round" strokeLinejoin="round">
    <path d="M5 4L1.5 7.5 5 11" />
    <path d="M10 4l3.5 3.5L10 11" />
    <path d="M9 2l-3 11" />
  </svg>
);

const IconBook = () => (
  <svg width="14" height="14" viewBox="0 0 14 14" fill="none" stroke="currentColor" strokeWidth="1.2" strokeLinecap="round" strokeLinejoin="round">
    <path d="M1 2.5A1.5 1.5 0 0 1 2.5 1h8A1.5 1.5 0 0 1 12 2.5v9a1.5 1.5 0 0 0-1.5-1.5h-8A1.5 1.5 0 0 1 1 11.5z" />
    <path d="M4 4h3" />
    <path d="M4 6.5h2" />
  </svg>
);

const IconLogout = () => (
  <svg width="15" height="15" viewBox="0 0 15 15" fill="none" stroke="currentColor" strokeWidth="1.2" strokeLinecap="round" strokeLinejoin="round">
    <path d="M5.5 13H2.5a1 1 0 0 1-1-1V3a1 1 0 0 1 1-1h3" />
    <path d="M8.5 10.5l3-3-3-3" />
    <path d="M5.5 7.5h6" />
  </svg>
);

const IconWrench = () => (
  <svg width="15" height="15" viewBox="0 0 15 15" fill="none" stroke="currentColor" strokeWidth="1.2" strokeLinecap="round" strokeLinejoin="round">
    <path d="M10.5 1.5a3.5 3.5 0 0 0-4.95 4.95L2 10l1 1 3.55-3.55A3.5 3.5 0 0 0 11.5 2.5l-1-1z" />
    <path d="M6 6l3 3" />
  </svg>
);

export function SettingsPanel({ open, onClose }: SettingsPanelProps) {
  const [tools, setTools] = useState<ToolPermission[]>([]);
  const [saving, setSaving] = useState(false);
  const [loggingOut, setLoggingOut] = useState(false);

  // Developer sub-menu
  const [devMenuOpen, setDevMenuOpen] = useState(false);

  // PAT state
  const [patSettings, setPatSettings] = useState<PatSettings>({
    token: "",
    baseUrl: "https://onyxplat.top",
    agentName: "whatsapp-pi-agent",
    enabled: false,
  });
  const [patSaving, setPatSaving] = useState(false);
  const [patTesting, setPatTesting] = useState(false);
  const [patTestResult, setPatTestResult] = useState<{ success: boolean; error?: string } | null>(null);
  const [patProjects, setPatProjects] = useState<PatProject[]>([]);
  const [loadingProjects, setLoadingProjects] = useState(false);
  const [showToken, setShowToken] = useState(false);

  useEffect(() => {
    if (open) {
      window.electronAPI.getToolPermissions().then(setTools);
      window.electronAPI.getPatSettings().then(setPatSettings);
      setDevMenuOpen(false);
    }
  }, [open]);

  async function handleToggle(toolName: string) {
    const updated = tools.map((t) =>
      t.name === toolName ? { ...t, enabled: !t.enabled } : t
    );
    setTools(updated);

    setSaving(true);
    const disabledNames = updated.filter((t) => !t.enabled).map((t) => t.name);
    await window.electronAPI.setToolPermissions(disabledNames);
    setSaving(false);
  }

  async function handleLogout() {
    setLoggingOut(true);
    await window.electronAPI.logout();
    setLoggingOut(false);
    onClose();
  }

  // --- PAT handlers ---

  async function handlePatSave() {
    setPatSaving(true);
    setPatTestResult(null);
    await window.electronAPI.setPatSettings(patSettings);
    setPatSaving(false);
  }

  async function handlePatTest() {
    setPatTesting(true);
    setPatTestResult(null);
    const result = await window.electronAPI.testPatConnection(patSettings);
    setPatTestResult(result);
    setPatTesting(false);
  }

  async function handleLoadProjects() {
    setLoadingProjects(true);
    const projects = await window.electronAPI.getPatProjects(patSettings);
    setPatProjects(projects);
    setLoadingProjects(false);
  }

  function updatePatField(field: keyof PatSettings, value: string | boolean) {
    setPatSettings((prev) => ({ ...prev, [field]: value }));
    setPatTestResult(null);
  }

  if (!open) return null;

  return (
    <div className="settings-overlay" onClick={onClose}>
      <div className="settings-panel" onClick={(e) => e.stopPropagation()}>
        <div className="settings-header">
          <h3>Settings</h3>
          <button className="settings-close" onClick={onClose}><IconClose /></button>
        </div>

        <div className="settings-body">
          {/* Tool Permissions */}
          <div className="settings-section">
            <div className="settings-section-title">Tool Permissions</div>
            <p className="settings-section-desc">
              Control which tools the agent can use. Disabled tools will not be available to the AI.
            </p>

            <div className="settings-tool-list">
              {tools.map((tool) => (
                <label key={tool.name} className="settings-tool-item">
                  <div className="settings-tool-info">
                    <span className="settings-tool-name">{tool.label}</span>
                    <span className="settings-tool-desc">{tool.description}</span>
                  </div>
                  <div
                    className={`settings-toggle${tool.enabled ? " on" : ""}`}
                    onClick={() => handleToggle(tool.name)}
                  >
                    <div className="settings-toggle-knob" />
                  </div>
                </label>
              ))}
            </div>

            {saving && <div className="settings-saving">Saving...</div>}
          </div>

          {/* Developer Options - collapsible sub-menu */}
          <div className="settings-section">
            <div
              className="settings-section-title settings-section-collapsible"
              onClick={() => setDevMenuOpen(!devMenuOpen)}
            >
              <div className="settings-section-title-left">
                <IconWrench />
                <span>Developer Options</span>
              </div>
              <span className="settings-section-chevron">
                {devMenuOpen ? <IconChevronDown /> : <IconChevronRight />}
              </span>
            </div>

            {devMenuOpen && (
              <div className="settings-dev-submenu">
                <p className="settings-section-desc">
                  Configure a Personal Access Token (PAT) to submit agent contributions to OnyxPlat.
                  Get your token from{" "}
                  <a href="https://onyxplat.top" target="_blank" rel="noopener noreferrer">
                    onyxplat.top → Settings → Personal Access Tokens
                  </a>
                </p>

                <div className="pat-form">
                  {/* Enable toggle */}
                  <div className="pat-field-row">
                    <label className="pat-label">Enable PAT Integration</label>
                    <div
                      className={`settings-toggle${patSettings.enabled ? " on" : ""}`}
                      onClick={() => updatePatField("enabled", !patSettings.enabled)}
                    >
                      <div className="settings-toggle-knob" />
                    </div>
                  </div>

                  {/* Base URL */}
                  <div className="pat-field">
                    <label className="pat-label">API Base URL</label>
                    <input
                      className="pat-input"
                      type="text"
                      value={patSettings.baseUrl}
                      onChange={(e) => updatePatField("baseUrl", e.target.value)}
                      placeholder="https://onyxplat.top"
                    />
                  </div>

                  {/* Agent Name */}
                  <div className="pat-field">
                    <label className="pat-label">Agent Name</label>
                    <input
                      className="pat-input"
                      type="text"
                      value={patSettings.agentName}
                      onChange={(e) => updatePatField("agentName", e.target.value)}
                      placeholder="whatsapp-pi-agent"
                    />
                  </div>

                  {/* Token */}
                  <div className="pat-field">
                    <label className="pat-label">Personal Access Token</label>
                    <div className="pat-token-row">
                      <input
                        className="pat-input pat-token-input"
                        type={showToken ? "text" : "password"}
                        value={patSettings.token}
                        onChange={(e) => updatePatField("token", e.target.value)}
                        placeholder="pat_xxxxxxxxxxxxxxxx"
                      />
                      <button
                        className="pat-toggle-visibility"
                        onClick={() => setShowToken(!showToken)}
                        title={showToken ? "Hide token" : "Show token"}
                      >
                        {showToken ? <IconEyeOff /> : <IconEye />}
                      </button>
                    </div>
                    <p className="pat-hint">
                      <IconAlert /> Token only shown once when created. Store it securely.
                    </p>
                  </div>

                  {/* Action buttons */}
                  <div className="pat-actions">
                    <button
                      className="pat-btn pat-btn-secondary"
                      onClick={handlePatSave}
                      disabled={patSaving}
                    >
                      {patSaving ? "Saving..." : "Save Settings"}
                    </button>
                    <button
                      className="pat-btn pat-btn-primary"
                      onClick={handlePatTest}
                      disabled={patTesting || !patSettings.token}
                    >
                      {patTesting ? "Testing..." : "Test Connection"}
                    </button>
                  </div>

                  {/* Test result */}
                  {patTestResult && (
                    <div className={`pat-test-result ${patTestResult.success ? "success" : "error"}`}>
                      <span className="pat-test-result-icon">
                        {patTestResult.success ? <IconCheck /> : <IconX />}
                      </span>
                      {patTestResult.success
                        ? "Connection successful! Token is valid."
                        : `Connection failed: ${patTestResult.error}`}
                    </div>
                  )}

                  {/* Projects section */}
                  {patSettings.token && (
                    <div className="pat-projects-section">
                      <div className="pat-projects-header">
                        <span className="pat-label">Available Projects</span>
                        <button
                          className="pat-btn pat-btn-small"
                          onClick={handleLoadProjects}
                          disabled={loadingProjects}
                        >
                          {loadingProjects ? "Loading..." : "Load Projects"}
                        </button>
                      </div>
                      {patProjects.length > 0 && (
                        <div className="pat-projects-list">
                          {patProjects.map((p) => (
                            <div key={p.id} className="pat-project-item">
                              <span className="pat-project-name">{p.name}</span>
                              <span className="pat-project-id">{p.id}</span>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  )}

                  {/* Usage guide */}
                  <div className="pat-guide">
                    <details>
                      <summary className="pat-guide-summary">
                        <IconBook /> How to use
                      </summary>
                      <div className="pat-guide-content">
                        <p><strong>1. Get a PAT:</strong> Go to{" "}
                          <a href="https://onyxplat.top/settings/tokens" target="_blank" rel="noopener noreferrer">
                            onyxplat.top → Settings → Personal Access Tokens
                          </a>
                        </p>
                        <p><strong>2. Create token:</strong> Give it a name (e.g. "my-agent"). Default scopes are enough.</p>
                        <p><strong>3. Paste token:</strong> Copy the <code>pat_xxx</code> token and paste it above.</p>
                        <p><strong>4. Test & Save:</strong> Click "Test Connection" to verify, then "Save Settings".</p>
                        <p><strong>5. Use it:</strong> The agent can now submit contributions to OnyxPlat projects.</p>
                      </div>
                    </details>
                  </div>
                </div>
              </div>
            )}
          </div>

          {/* WhatsApp Account */}
          <div className="settings-section">
            <div className="settings-section-title">WhatsApp Account</div>
            <p className="settings-section-desc">
              Log out from WhatsApp Web. You will need to scan the QR code again to reconnect.
            </p>
            <button
              className="settings-logout-btn"
              onClick={handleLogout}
              disabled={loggingOut}
            >
              <IconLogout />
              {loggingOut ? "Logging out..." : "Log out from WhatsApp"}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
