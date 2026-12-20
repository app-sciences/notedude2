"use client";

import React from "react";
import { useTheme } from "./theme";
import { stripInline } from "./markdown";
import { InlineText } from "./NoteContent";
import { formatTimestamp } from "./noteSummary";

/*
 * Topics mode (#345; spec: Topics mode): the list of topics, the read-only topic page, and
 * the panels shown when Topics is off or has nothing yet. The host turns the worker's
 * documents into these plain props; nothing here knows about Firestore.
 */

const truncate: React.CSSProperties = { whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" };

// ------------------------------------------------------------------------------- list

export interface TopicRow {
  id: string;
  title: string;
  /** The first summary line, Markdown and all; the row strips the markup. */
  summary: string;
  /** Distinct source notes. */
  noteCount: number;
  /** Became active since the user last left the list. */
  isNew?: boolean;
  /** A source note is waiting for the worker. */
  updating?: boolean;
  /** Stale, or the last build failed or is paused. */
  outOfDate?: boolean;
  /** With a search active: titles of the source notes whose passages matched. */
  matchedIn?: string[];
}

export interface TopicListProps {
  topics: TopicRow[];
  selectedId: string | null;
  onSelect?: (id: string) => void;
  /** Fill the viewport instead of sitting in a fixed column — narrow layouts. */
  fullWidth?: boolean;
  listRef?: React.Ref<HTMLDivElement>;
}

const notes = (n: number) => `${n} note${n === 1 ? "" : "s"}`;

function Mark({ testId, children }: { testId: string; children: React.ReactNode }) {
  const { c, t } = useTheme();
  return (
    <span
      data-testid={testId}
      style={{
        fontSize: t.fontSizes.xxs,
        textTransform: "uppercase",
        letterSpacing: t.letterSpacings.label,
        color: c.fg.muted,
        border: `1px solid ${c.border.default}`,
        borderRadius: t.radii.sm,
        padding: `0 ${t.space.xxs}px`,
        marginLeft: t.space.xs,
        flexShrink: 0,
      }}
    >
      {children}
    </span>
  );
}

/** One topic row: title and marks on top, note count and summary below. Two lines, like a note row. */
export function TopicListItem({ topic, selected, onClick }: { topic: TopicRow; selected: boolean; onClick?: () => void }) {
  const { c, t } = useTheme();
  return (
    <div
      data-testid="topic-item"
      data-topic-id={topic.id}
      data-selected={selected ? "true" : "false"}
      onClick={onClick}
      style={{
        padding: t.space.md,
        cursor: "pointer",
        background: selected ? c.bg.selected : "transparent",
      }}
    >
      <div style={{ display: "flex", alignItems: "baseline", minWidth: 0 }}>
        <span data-testid="topic-item-title" style={{ fontSize: t.fontSizes.md, minWidth: 0, ...truncate }}>
          {topic.title}
        </span>
        {topic.isNew && <Mark testId="topic-new">new</Mark>}
        {topic.updating && <Mark testId="topic-updating">updating</Mark>}
        {topic.outOfDate && <Mark testId="topic-out-of-date">may be out of date</Mark>}
      </div>
      <div data-testid="topic-item-meta" style={{ fontSize: t.fontSizes.sm, color: c.fg.muted, ...truncate }}>
        {notes(topic.noteCount)} | {stripInline(topic.summary)}
      </div>
      {topic.matchedIn && topic.matchedIn.length > 0 && (
        <div data-testid="topic-matched" style={{ fontSize: t.fontSizes.sm, color: c.fg.muted, ...truncate }}>
          matched in: {topic.matchedIn.join(", ")}
        </div>
      )}
    </div>
  );
}

/** The list pane in Topics mode. Keeps the selected row on screen, like the note list (#193). */
export function TopicList({ topics, selectedId, onSelect, fullWidth = false, listRef }: TopicListProps) {
  const { t } = useTheme();
  const paneRef = React.useRef<HTMLDivElement | null>(null);
  const setPaneRef = React.useCallback(
    (el: HTMLDivElement | null) => {
      paneRef.current = el;
      if (typeof listRef === "function") listRef(el);
      else if (listRef) (listRef as React.MutableRefObject<HTMLDivElement | null>).current = el;
    },
    [listRef],
  );
  const order = topics.map((r) => r.id).join("\n");
  React.useLayoutEffect(() => {
    paneRef.current?.querySelector('[data-selected="true"]')?.scrollIntoView({ block: "nearest" });
  }, [selectedId, order]);

  return (
    <div
      ref={setPaneRef}
      data-testid="topic-list"
      style={{ width: fullWidth ? "100%" : t.sizes.listPaneWidth, overflowY: "auto" }}
    >
      {topics.map((topic) => (
        <TopicListItem
          key={topic.id}
          topic={topic}
          selected={topic.id === selectedId}
          onClick={() => onSelect?.(topic.id)}
        />
      ))}
    </div>
  );
}

// ------------------------------------------------------------------------------- page

export type TopicLineKind = "text" | "bullet" | "todo" | "quote";

/** A source chip: the label (the source note's title) and its cursor stop. */
export interface TopicChip { label: string; stop: number }

export interface TopicPageLine { text: string; kind: TopicLineKind; chips: TopicChip[] }

export interface TopicPageViewProps {
  title: string;
  noteCount: number;
  /** When the page was last compiled, or null if never. */
  rebuiltAt: number | null;
  summary: TopicPageLine[];
  sections: Array<{ heading: string; lines: TopicPageLine[] }>;
  /** The cursor's stop (an index into the page's chips in reading order), or null. */
  cursor: number | null;
  onOpenSource?: (stop: number) => void;
  updating?: boolean;
  outOfDate?: boolean;
}

const GLYPH: Record<TopicLineKind, string | null> = { text: null, bullet: "•", todo: "☐", quote: null };

function PageLine({ line, cursor, onOpenSource }: { line: TopicPageLine; cursor: number | null; onOpenSource?: (stop: number) => void }) {
  const { c, t } = useTheme();
  const atCursor = line.chips.some((chip) => chip.stop === cursor);
  const glyph = GLYPH[line.kind];
  return (
    <div
      data-testid="topic-line"
      data-kind={line.kind}
      data-cursor={atCursor ? "true" : "false"}
      style={{
        display: "flex",
        gap: "1ch",
        padding: `0 ${t.space.xxs}px`,
        borderRadius: t.radii.sm,
        background: atCursor ? c.bg.passage : "transparent",
        borderLeft: line.kind === "quote" ? `2px solid ${c.border.default}` : undefined,
        paddingLeft: line.kind === "quote" ? "1ch" : undefined,
        color: line.kind === "quote" ? c.fg.muted : undefined,
      }}
    >
      {glyph && <span aria-hidden="true" style={{ flexShrink: 0 }}>{glyph}</span>}
      <span style={{ minWidth: 0, whiteSpace: "pre-wrap" }}>
        <InlineText text={line.text} premium />
        {line.chips.map((chip) => (
          <button
            key={chip.stop}
            type="button"
            data-testid="topic-source"
            data-stop={chip.stop}
            data-cursor={chip.stop === cursor ? "true" : "false"}
            title={`Open "${chip.label}"`}
            // A click must not take focus from the app, or the next key would miss it.
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => onOpenSource?.(chip.stop)}
            style={{
              marginLeft: "1ch",
              font: "inherit",
              fontSize: t.fontSizes.xs,
              color: c.fg.muted,
              background: c.bg.code,
              border: `1px solid ${chip.stop === cursor ? c.fg.muted : "transparent"}`,
              borderRadius: t.radii.sm,
              padding: `0 ${t.space.xxs}px`,
              cursor: "pointer",
              maxWidth: "24ch",
              verticalAlign: "baseline",
              ...truncate,
            }}
          >
            {chip.label}
          </button>
        ))}
      </span>
    </div>
  );
}

/** The read-only topic page in the content pane. */
export function TopicPageView({
  title, noteCount, rebuiltAt, summary, sections, cursor, onOpenSource, updating = false, outOfDate = false,
}: TopicPageViewProps) {
  const { c, t } = useTheme();
  const rootRef = React.useRef<HTMLDivElement | null>(null);
  React.useLayoutEffect(() => {
    rootRef.current?.querySelector('[data-testid="topic-source"][data-cursor="true"]')?.scrollIntoView({ block: "nearest" });
  }, [cursor, title]);

  const meta = [`from ${notes(noteCount)}`];
  if (rebuiltAt !== null) meta.push(`rebuilt ${formatTimestamp(rebuiltAt)}`);
  if (updating) meta.push("updating");
  if (outOfDate) meta.push("may be out of date");

  return (
    <div ref={rootRef} data-testid="topic-page" style={{ display: "flex", flexDirection: "column", gap: t.space.sm }}>
      <div data-testid="topic-page-title" style={{ fontSize: t.fontSizes.h1, fontWeight: t.fontWeights.bold }}>
        {title}
      </div>
      <div data-testid="topic-page-meta" style={{ fontSize: t.fontSizes.sm, color: c.fg.muted }}>
        {meta.join(" · ")}
      </div>
      {summary.length > 0 && (
        <div data-testid="topic-summary" style={{ marginTop: t.space.sm }}>
          {summary.map((line, i) => (
            <PageLine key={i} line={line} cursor={cursor} onOpenSource={onOpenSource} />
          ))}
        </div>
      )}
      {sections.map((section, s) => (
        <div key={s} data-testid="topic-section" style={{ marginTop: t.space.md }}>
          <div
            data-testid="topic-section-heading"
            style={{ fontSize: t.fontSizes.h2, fontWeight: t.fontWeights.bold, marginBottom: t.space.xs }}
          >
            {section.heading}
          </div>
          {section.lines.map((line, i) => (
            <PageLine key={i} line={line} cursor={cursor} onOpenSource={onOpenSource} />
          ))}
        </div>
      ))}
    </div>
  );
}

// ------------------------------------------------------------------------------- panels

function Panel({ testId, children }: { testId: string; children: React.ReactNode }) {
  const { t } = useTheme();
  return (
    <div
      data-testid={testId}
      style={{ display: "flex", flexDirection: "column", gap: t.space.md, maxWidth: "64ch", whiteSpace: "pre-wrap" }}
    >
      {children}
    </div>
  );
}

/** Topics is off: what it does, what is sent where, and the key that turns it on. */
export function TopicsOffPanel() {
  const { t } = useTheme();
  return (
    <Panel testId="topics-off">
      <div style={{ fontSize: t.fontSizes.h2, fontWeight: t.fontWeights.bold }}>Topics</div>
      <div>
        Topics gathers everything you wrote about one subject, across all your notes, into a single
        read-only page. Every line links back to the passage it came from.
      </div>
      <div>
        To build the pages, the text of your notes is sent to Google&apos;s Gemini models on Vertex AI.
        It is not used for training. Notes tagged #private are never sent.
      </div>
      <div>Turning Topics off deletes every topic page. It never touches your notes.</div>
      <div style={{ fontWeight: t.fontWeights.bold }}>Shift+O turns Topics on.</div>
    </Panel>
  );
}

/** Topics is on but there is nothing to show yet. */
export function TopicsEmptyPanel() {
  return (
    <Panel testId="topics-empty">
      <div>No topics yet.</div>
      <div>Topic pages appear here a few minutes after you write. Shift+N goes back to your notes.</div>
    </Panel>
  );
}

export interface TopicsOffConfirmDialogProps {
  onConfirm?: () => void;
  onCancel?: () => void;
}

/** `Shift+O` with Topics on: turning it off deletes every topic page, so it asks first. */
export function TopicsOffConfirmDialog({ onConfirm, onCancel }: TopicsOffConfirmDialogProps) {
  const { c, t } = useTheme();
  const hint = { cursor: "pointer", color: c.fg.default, background: "transparent", border: "none", padding: 0, font: "inherit" } as const;
  return (
    <div
      data-testid="topics-off-confirm"
      onClick={onCancel}
      style={{
        position: "fixed",
        inset: 0,
        background: c.overlay.scrim,
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        zIndex: t.zIndices.dialog,
      }}
    >
      <div
        role="alertdialog"
        aria-label="confirm turning Topics off"
        onClick={(e) => e.stopPropagation()}
        style={{
          background: c.bg.dialog,
          border: `1px solid ${c.border.strong}`,
          borderRadius: t.radii.md,
          padding: `${t.space.lg}px ${t.space.xl}px`,
          minWidth: t.sizes.dialogMinWidth,
          maxWidth: "min(90vw, 480px)",
          fontFamily: t.fonts.mono,
          fontSize: t.fontSizes.md,
          color: c.fg.default,
        }}
      >
        <div style={{ marginBottom: t.space.touch }}>
          <span style={{ opacity: t.opacities.dim }}>$ </span>
          Turn Topics off? This deletes every topic page. Your notes are not touched.
        </div>
        <div style={{ display: "flex", gap: t.space.xl, fontSize: t.fontSizes.sm }}>
          <button type="button" data-testid="topics-off-yes" onClick={onConfirm} style={hint}>
            [Enter] turn off
          </button>
          <button type="button" data-testid="topics-off-no" onClick={onCancel} style={{ ...hint, opacity: t.opacities.dim }}>
            [Esc] keep
          </button>
        </div>
      </div>
    </div>
  );
}
