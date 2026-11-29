import React from "react";
import { colors } from "./tokens";
const URL_RE = /https?:\/\/[^\s<>"]+/g;

/** Splits text into nodes, turning bare URLs into new-tab links that inherit their colour. */
export function renderWithLinks(text: string): React.ReactNode[] {
  const parts: React.ReactNode[] = [];
  let last = 0;
  for (const m of text.matchAll(URL_RE)) {
    if (m.index! > last) parts.push(text.slice(last, m.index));
    parts.push(
      <a
        key={m.index}
        href={m[0]}
        target="_blank"
        rel="noopener noreferrer"
        style={{ color: "inherit", textDecorationColor: colors.fg.subtle.dark }}
      >
        {m[0]}
      </a>
    );
    last = m.index! + m[0].length;
  }
  if (last < text.length) parts.push(text.slice(last));
  return parts;
}
