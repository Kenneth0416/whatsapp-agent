import { useEffect, useRef, useCallback } from "react";
import type { SlashCommand } from "../commands";

interface CommandMenuProps {
  commands: SlashCommand[];
  selectedIndex: number;
  onSelect: (cmd: SlashCommand) => void;
}

export function CommandMenu({ commands, selectedIndex, onSelect }: CommandMenuProps) {
  const itemRefs = useRef<Map<number, HTMLDivElement>>(new Map());

  const setItemRef = useCallback((index: number, el: HTMLDivElement | null) => {
    if (el) itemRefs.current.set(index, el);
    else itemRefs.current.delete(index);
  }, []);

  useEffect(() => {
    itemRefs.current.get(selectedIndex)?.scrollIntoView({ block: "nearest" });
  }, [selectedIndex]);

  if (commands.length === 0) return null;

  return (
    <div className="command-menu">
      {commands.map((cmd, i) => (
        <div
          key={cmd.name}
          ref={(el) => setItemRef(i, el)}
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
