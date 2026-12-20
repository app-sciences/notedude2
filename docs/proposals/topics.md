# Proposal: Topics

> **Not part of the spec.** This is a product proposal, not a decision. Nothing here is built yet, and no test should cover it. It joins [`spec.md`](../../spec.md) one part at a time, once each part is decided. How it would be built is in [`topics-architecture.md`](topics-architecture.md). Tracking issue: #341.

_note_dude Topics spec · Dec 19, 2026 · @Leo_

## Summary

Topics lets people write however they like, one long note or many, while AI organizes everything into topic pages. Each topic page compiles everything said about one subject, such as a client, into one clean note with a summary, sections and lists.

The problem is filing, not writing. Deciding where a thought goes is friction, so people capture less, and notes and AI chats pile up unsorted. AI chat search is also vague about exact keyword matches. note_dude already stores everything durably with keyword, fuzzy and SQL search. Topics adds the organizing layer on top.

> **Note (architecture review, 2026-12-20):** today the app has keyword and tag search only (`noteMatchesQuery` in `src/lib/noteList.ts`). Fuzzy and SQL search are proposed in [`2026-11-product-direction.md`](2026-11-product-direction.md) and are not built yet.

## Goals and non-goals

Goals:

- Zero filing: capture first, organize later, automatically
- Topic pages that read like a well-kept note, built from many scattered notes
- Every compiled line traceable to its source, so AI mistakes are visible and fixable
- Make mobile worthwhile through voice capture

Non-goals:

- A separate "stream mode" or new paradigm users must choose
- A general AI agent or chat assistant
- Replacing or rewriting the user's original notes

## Core concept

Topics are views, not a mode. Users keep writing notes exactly as today. The product nudges them toward one long running note, especially by voice, but never forces it.

- **Notes are the source of truth.** AI never edits or moves them.
- **Topics are lenses.** A topic page is generated from notes and can be regenerated at any time.
- **One subject, many notes.** A topic gathers passages from any number of notes, including parts of one long note.
- **No data loss.** Deleting or regenerating a topic never touches the notes behind it.

## UI

The existing three panes stay: Search Pane on top, Note List Pane on the left, Note Content Pane on the right. The list pane becomes multimodal, with two modes switched by a keyboard shortcut.

| Element | Notes mode | Topics mode |
|---|---|---|
| Note List Pane | All notes, as today | All topics, one row each |
| Content Pane | The note, editable | The compiled topic page, read-only |
| Search Pane | Searches notes | Searches topics |
| Switch | Shortcut flips to Topics | Same shortcut flips to Notes |

Topic page layout:

1. Summary at the top, same shape as saved conversations
2. Sections with headings and lists below it
3. Each line links to its source passage; one keystroke jumps to that spot in the original note

> **Note (2026-12-20):** the founder asked for N and T as the switch keys. Bare `t` already starts the task-list chords, so the architecture proposes `Shift+N` (Notes) and `Shift+T` (Topics). If the task shortcuts are rethought and move off `t`, the switch becomes plain N and T (#343). See [Topics mode in the web app](topics-architecture.md#topics-mode-in-the-web-app).

**Consistency rule:** the same shortcuts, search box and behavior work in both modes. Search always covers whatever the list is showing; there are no special cases.

## Topic generation

A background job splits notes into passages, assigns each passage to one or more topics, and rebuilds the affected topic pages.

1. **Chunk:** split new or changed notes into passages by subject
2. **Assign:** match each passage to existing topics or propose a new one
3. **Compile:** rewrite each affected topic page (summary + sections), keeping a link per line to its source passage
4. **Store:** save topic pages and passage links in the database so they are searchable

**Model:** a cheap hosted non-frontier model (for example Qwen) through an API at launch. Sorting and summarizing need no frontier reasoning. Self-hosting or on-demand GPUs are deferred until volume justifies them.

> **Note (2026-12-20):** after the hosted-Qwen research, the founder chose Gemini on Google Cloud, called from Cloud Functions through Vertex AI, and picked Gemini 3.5 Flash-Lite over 3.8 Flash. See [Model and provider](topics-architecture.md#model-and-provider).

**Corrections:** users can move a passage to another topic, remove it, merge two topics, or rename one. Corrections are kept and respected on every rebuild.

## Search

Search is the core promise: exact matches always work, because notes are stored as real text, not summaries.

- Keyword, fuzzy and SQL search run on notes in Notes mode and on topic pages in Topics mode
- Results in Topics mode show which source notes matched, so a remembered word always leads back to the original
- One shortcut re-runs the current query in the other mode without retyping

## Mobile and voice

Topics makes a mobile app worth building. A keyboard-first mobile app adds little over Google Keep, but voice capture into one running note does.

- Tap, talk, done: speech is transcribed and appended to the running note
- Raw audio is not stored; current transcription quality is good enough
- Topic pages are readable on mobile and update after the next rebuild

## Pricing

Topics is a premium feature, because every rebuild costs model tokens. New users get 30 days of full Topics free.

| Tier | Topic rebuilds | Existing topics |
|---|---|---|
| Trial, first 30 days | Live, after each change | Full access |
| Free, after trial | Once a week, batched | Kept and readable |
| Paid | Live, after each change | Full access |

The drop after the trial is speed, not data or features. Nothing a user created is ever removed. Weekly batching also keeps free-tier costs low.

> **Note (architecture review, 2026-12-20):** the launch decision in #173 is that everything is free at launch and billing comes after. If Topics ships before billing, every user is on the live tier, with the per-user budgets in the architecture doc.

## Positioning

note_dude stays a specialist notes app, not a general AI assistant. It is the durable memory that AI chats lack: everything stored, exact search that works, organized automatically.

- **Against Mem:** Mem pioneered self-organizing notes, then drifted into a generic AI agent and pulled back automatic organizing. Reviewers flagged confidently wrong filing and poor handling of structured notes. Topics answers both with source links and untouched original notes.
- **Against foundation models:** never pitch as a subset of Claude or ChatGPT. Pitch as their hard drive, connected through the note_dude MCP server and Claude plugin.
- **Message:** lead with the feeling, never lose a thought again; durable storage and exact search are how it is delivered.

## Related features and open questions

Related:

- **File this chat:** a command in any AI chat that saves the whole conversation into note_dude, where Topics organizes it
- **Notion integration:** tracked in #313

Open questions (the architecture doc recommends an answer for each, see [Answers to the open questions](topics-architecture.md#answers-to-the-open-questions)):

- [ ] What triggers a rebuild for paid users: every save, idle time, or a fixed interval?
- [ ] Can a passage belong to several topics, or only one?
- [ ] Does the user approve new topics, or does AI create them freely?
- [ ] How are corrections shown and undone?
- [ ] Which hosted model and provider at launch, and what is the cost per active user?
- [ ] Final name for the long running note
