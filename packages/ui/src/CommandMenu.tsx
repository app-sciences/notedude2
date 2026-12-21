"use client";

import React from "react";
import { useTheme } from "./theme";

export interface CommandMenuItem {
  id: string;
  label: string;
  /** The shortcut that does the same thing, shown dim on the right so the menu teaches it. */
  keys: string;
}

export interface CommandMenuProps {
  items: CommandMenuItem[];
  /** Index of the keyboard-highlighted row. */
  selectedIndex: number;
  onSelect: (index: number) => void;
}

/**
 * The `/` command menu (#312). It hangs beneath the search bar exactly where the search tag
 * list does, and looks like it: the prompt is the one place to type, and a query starting
 * with `/` swaps notes for commands.
 */
export function CommandMenu({ items, selectedIndex, onSelect }: CommandMenuProps) {
  const { c, t } = useTheme();
  const listRef = React.useRef<HTMLDivElement>(null);

  // Keep the highlighted row in view as the arrows walk a list taller than the menu.
  React.useEffect(() => {
    const row = listRef.current?.querySelector<HTMLElement>('[data-selected="true"]');
    row?.scrollIntoView?.({ block: "nearest" });
  }, [selectedIndex, items]);

  return (
    <div
      data-testid="command-menu"
      ref={listRef}
      style={{
        position: "absolute",
        top: 0,
        left: 0,
        right: 0,
        maxHeight: "50vh",
        overflowY: "auto",
        padding: `${t.space.xs}px ${t.space.md}px`,
        background: c.bg.raised,
        border: `1px solid ${c.border.subtle}`,
      }}
    >
      {items.length === 0 ? (
        <div data-testid="command-menu-empty" style={{ padding: `${t.space.xs}px ${t.space.md}px`, opacity: t.opacities.dim }}>
          no matching command
        </div>
      ) : (
        items.map((item, i) => (
          <div
            key={item.id}
            data-testid="command-item"
            data-command={item.id}
            data-selected={i === selectedIndex ? "true" : "false"}
            onClick={() => onSelect(i)}
            style={{
              display: "flex",
              justifyContent: "space-between",
              gap: t.space.md,
              padding: `${t.space.xs}px ${t.space.md}px`,
              cursor: "pointer",
              background: i === selectedIndex ? c.bg.selected : "transparent",
            }}
          >
            <span>{item.label}</span>
            <span style={{ opacity: t.opacities.dim, whiteSpace: "nowrap" }}>{item.keys}</span>
          </div>
        ))
      )}
    </div>
  );
}
