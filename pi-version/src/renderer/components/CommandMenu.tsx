import type { SlashCommand } from "../commands";

interface CommandMenuProps {
  commands: SlashCommand[];
  selectedIndex: number;
  onSelect: (cmd: SlashCommand) => void;
}

export function CommandMenu({ commands, selectedIndex, onSelect }: CommandMenuProps) {
  if (commands.length === 0) return null;

  return (
    <div className="command-menu">
      {commands.map((cmd, i) => (
        <div
          key={cmd.name}
          className={`command-menu-item${i === selectedIndex ? " selected" : ""}`}
          onMouseDown={(e) => {
            e.preventDefault();
            onSelect(cmd);
          }}
        >
          <span className="command-menu-name">/{cmd.name}</span>
          {cmd.args && <span className="command-menu-args">{cmd.args}</span>}
          <span className="command-menu-sep">&mdash;</span>
          <span className="command-menu-desc">{cmd.description}</span>
        </div>
      ))}
    </div>
  );
}
