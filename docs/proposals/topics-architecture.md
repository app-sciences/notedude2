# Proposal: Topics architecture (December 2026)

> **Not part of the spec.** This is a design proposal for [`topics.md`](topics.md). Nothing here is built or decided, and no test should cover it yet. Tracking issue: #341. Research was done on 2026-12-20; prices and model availability change often, so recheck the [sources](#sources) before building.

## Summary

- **Model:** Qwen4-35B-A3B, Qwen's first open-weight Qwen4 model (Apache 2.0, released 4 Dec 2026, 1M-token context). It is the strongest model under 150B parameters on the Artificial Analysis index and fast enough for live rebuilds. Open weights mean the same model runs on several hosts today and on our own GPUs later, so a host change never changes behaviour.
- **Provider:** DeepInfra as primary and Together AI as fallback. Both serve the same weights from US infrastructure with zero data retention and no training on inputs. Alibaba Cloud's own API keeps prompts up to 30 days by default, and Google Vertex AI retired its managed Qwen models on 21 Oct 2026, so neither is recommended.
- **Pipeline:** a background worker in `notedude_mcp` (the existing Firebase Functions codebase) runs *split → chunk → assign → compile → validate → store*. Splitting is deterministic code; only changed text reaches the model.
- **When pages rebuild:** two minutes after the user stops changing notes, and at most ten minutes after the first unbuilt change while they keep writing. Opening Topics mode with pending changes builds at once. Not on every save: the editor saves every 500 ms while typing.
- **Caching:** content hashes at every step (block, passage, topic input), so unchanged text never goes to the model twice and duplicate jobs do nothing. The provider caches the stable prompt prefix. The web app reads finished pages from Firestore with its offline cache, so reading Topics never calls a model.
- **Trust:** every compiled line must cite passages that exist, and numbers, dates, emails, URLs and tags in a line must appear word for word in its sources. Lines that fail are dropped, not shown. User corrections are applied in code after the model, so the model can never undo them.
- **Privacy:** Topics is opt-in, notes with an exclusion tag are never sent, and turning Topics off deletes everything it derived. Notes themselves are never written by the worker.
- **Cost:** about **$1.30 per month for a heavy writer** and **$0.30 for a typical one** with Qwen4-35B-A3B. Cost did not decide the model: the same workload on Qwen4-Max would be about $23 per month, and an eval gate picks the model on quality before launch.

## Contents

- [What exists today](#what-exists-today)
- [Model and provider](#model-and-provider)
- [Pipeline](#pipeline)
- [When views are recalculated](#when-views-are-recalculated)
- [Caching](#caching)
- [Data model](#data-model)
- [Search in Topics mode](#search-in-topics-mode)
- [Corrections](#corrections)
- [Privacy, security and limits](#privacy-security-and-limits)
- [Evaluation gate](#evaluation-gate)
- [Cost per active user](#cost-per-active-user)
- [Where the code goes](#where-the-code-goes)
- [Phasing](#phasing)
- [Answers to the open questions](#answers-to-the-open-questions)
- [Risks](#risks)
- [Related issues](#related-issues)
- [Sources](#sources)

## What exists today

These facts constrain the design (checked in the repos on 2026-12-20):

- **Notes** live at `users/{uid}/notes/{noteId}` in Firestore with a closed schema: `content`, `pinned`, `tagPinned`, `createdAt`, `updatedAt` (`firestore.rules`, `hasOnly`). Tags are words in the content (`#work`), archive is the `#archived` tag. Topics adds **no field to notes**; everything it derives lives in its own collections.
- **Writes** come from the web editor (debounced every 500 ms while typing, `App.tsx`), the task-move and archive shortcuts, the MCP server (`create_note`, `update_note`, `archive_note`, audio notes), Google Keep and Tasks sync, and backup import. A Firestore trigger sees all of them; client-side hooks would miss most.
- **Search** is client-side: every note is in memory and `noteMatchesQuery` (`src/lib/noteList.ts`) does word and whole-tag matching. There is no fuzzy or SQL search yet. Those are proposed in [`2026-11-product-direction.md`](2026-11-product-direction.md).
- **Server code** is `notedude_mcp`: Firebase Functions (Node 22, `firebase-functions` 7, `us-central1`) with a ports-and-adapters layout, the `openai` SDK (already used for transcription and summaries) and keyless CI deploys. In both DEV and PROD the web app and the MCP server share one Firebase project, so a trigger there sees the web app's writes.
- **No server is in the request path** of the web app (static export). Topics keeps it that way: the browser only reads finished pages and writes corrections.

## Model and provider

### What is available (December 2026)

| Option | Qwen models | Data handling | Verdict |
|---|---|---|---|
| **Google Vertex AI** (our own cloud) | None managed. All four Qwen MaaS models (Qwen3-235B-2507, Qwen3-Coder-480B, Qwen3-Next-80B instruct and thinking) were **retired on 21 Oct 2026**; Google suggests self-deploying from Model Garden. | Google Cloud terms | Not available as an API. Self-deploying is the spec's deferred "self-host" path. |
| **Amazon Bedrock** | Qwen3 generation only (2025 models: 235B-2507, Next-80B, 32B, Coder) | AWS terms | A generation behind, and adds a second cloud's credentials. |
| **Alibaba Cloud Model Studio** (first party) | Everything, including closed models: Qwen4-Max (16 Nov 2026, $1.50 / $4.50 per M tokens), Qwen3.8-Flash ($0.15 / $0.47), and the open Qwen4-35B-A3B ($0.06 / $0.36). Regions include Singapore, US (Virginia) and Frankfurt. | Prompts and responses kept **up to 30 days** by default. Zero data retention only for enterprise customers through an account manager, and not for batch. Its no-training statement sits in the ZDR section only. | Best model range, weakest fit with "don't look". Keep as the source for Qwen4-Max in the eval only. |
| **US inference hosts serving open weights** | Qwen4-35B-A3B and Qwen3.8-27B (both Apache 2.0) on DeepInfra, Together, Modal, CoreWeave and others | **DeepInfra:** inputs not stored on disk, content not logged, not used for training. **Together:** zero data retention is the default for new organisations, not used for training. | **Recommended.** Same weights on several hosts, so failover and a later move to self-hosting don't change outputs. |

### Recommendation

**Model: Qwen4-35B-A3B**, for all three AI steps, with an eval gate before launch.

- The strongest model under 150B parameters on the Artificial Analysis Intelligence Index (25, against 20 for Qwen3.8-27B), first of 54 models on Pydantic's structured-extraction benchmark (10/10 in tool-calling mode), 1M-token context, about 120 tokens per second, Apache 2.0.
- **Cost did not decide this** (project rule). It is chosen for privacy (open weights on zero-retention hosts), portability (several hosts now, self-host later) and structured output. The caveat is real: one user-run test found Qwen3.8-27B follows formatting rules better. So the [evaluation gate](#evaluation-gate) compares Qwen4-35B-A3B, Qwen3.8-27B and Qwen4-Max on synthetic notes, and the winner on faithfulness ships, whatever it costs.
- **Settings:** chunk and assign with reasoning off (`reasoning_effort: "none"`), compile with `reasoning_effort: "low"` because thinking helps format adherence, escalating to `"high"` on a validation retry. Start from Qwen's recommended sampling for each mode and tune in the eval. Always request `response_format: json_schema` (strict), and still validate, because output can be cut off at `max_tokens`.

**Provider: DeepInfra primary, Together fallback.** Both expose an OpenAI-compatible API, so the existing `openai` SDK works with a different `baseURL` and key. Same weights on both means a fallback gives the same kind of output. Do not use either host's batch API: batch inputs are written to disk (Together keeps batch files 7 days), and Together's batch discount currently covers only two audio models, not chat models.

**Embeddings: not at launch.** A user's topic catalog fits in the prompt (300 topics at about 50 tokens each is 15k tokens, cached as a prefix). When a user passes about 300 topics, add an open Qwen embedding model and Firestore vector search (up to 2048 dimensions, flat index, nearest-neighbour queries) to shortlist the 30 most likely topics per passage.

**One port, swappable.** A `TopicModel` port with one OpenAI-compatible adapter. Provider, model id and prompt version are configuration and are recorded on every compiled page, so a change of model triggers a controlled recompile (see [invalidation](#what-invalidates-what)).

## Pipeline

```mermaid
flowchart TD
    W["Note write<br/>(editor, MCP, Keep sync, import)"] --> T["Firestore trigger<br/>onDocumentWritten"]
    T -->|content unchanged| X["ignore"]
    T -->|content changed| Q["queue marker<br/>topicsQueue/{noteId}"]
    T --> E["enqueue debounced build<br/>Cloud Tasks, dedup id"]
    UI["Open Topics mode<br/>or 'rebuild now'"] --> B
    E -->|"2 min idle, max 10 min"| B["Build task<br/>one per user, lease"]
    B --> S["1 Split into blocks<br/>no AI, block hashes"]
    S -->|only changed blocks| C["2 Chunk<br/>Qwen, skip short notes"]
    C --> A["3 Assign to topics<br/>Qwen, catalog prefix cached"]
    A --> K["Apply user corrections<br/>in code, after the model"]
    K --> P["4 Compile affected topics<br/>Qwen, only if inputHash changed"]
    P --> V["Validate every line<br/>sources and exact tokens"]
    V -->|pass| D["5 Store pages<br/>users/{uid}/topics"]
    V -->|fail| R["retry, then fallback provider,<br/>else keep old page, mark stale"]
    D --> CL["Web app reads pages<br/>Firestore, offline cache"]
```

### 1. Split (code, no AI)

The note is cut into **blocks**: paragraphs separated by blank lines, headings, runs of list or checklist items, and fenced code. A block longer than about 300 tokens is cut at sentence ends. Each block gets a hash of its normalised text. Blocks are the unit of change detection: an edit changes a few block hashes and leaves the rest alone. In a long running note that only grows at the end, only the tail changes.

Notes carrying the exclusion tag (name to decide, for example `#private`) are never split or sent, and any passages they had are deleted. Archived notes keep their passages but drop out of compiled pages, so unarchiving brings them back without a model call.

### 2. Chunk (AI, only when needed)

- **A short note is one passage** (one block, or under about 150 words). No model call. Most notes are short, so most writes never reach this step.
- **Otherwise** the changed blocks plus two unchanged neighbours on each side go to the model, which groups consecutive blocks into passages and gives each a subject line of up to eight words. Output: `[{ blocks: [first, last], subject }]`. Code checks that groups are contiguous, cover every block sent and don't overlap.
- **Stable ids:** a passage id is a hash of the note id, its first block's hash and an occurrence counter. Unchanged passages keep their id across edits, and with it their topics and any user corrections.

### 3. Assign (AI)

- **Input:** the topic catalog first (id, title, one-line description, aliases from merges, three recent passage subjects), then up to 20 new or changed passages (subject, text, note title, date). The catalog is a stable prefix, so the provider's prompt cache serves it (DeepInfra bills cached input at 5%).
- **Output per passage:** up to three topics with one marked primary and a confidence, or a proposed new topic (title and description), or none.
- **Corrections win:** after the model answers, code applies the user's corrections. A passage the user moved stays where they put it; a passage they removed from a topic never returns to it; merged topics resolve through the alias map; renamed titles are locked; dismissed titles are listed in the prompt as "do not propose".
- **Topic sprawl guard** (the complaint against Mem): a proposed topic starts as *forming*, hidden from the list, until at least two passages from at least two notes support it. Then it appears with a "new" badge. Titles are de-duplicated by normalised match, and the model sees the catalog when proposing.
- **Nothing is lost:** passages with no topic go to an **Unsorted** row at the end of the Topics list.
- **Cold start and upkeep:** when a user first turns Topics on, existing notes are processed oldest first, so the catalog grows the way the notes did. After that backfill, and weekly, a consolidation pass asks the model which topics duplicate each other. It merges on its own only topics that the AI created, that no correction touches, and only at high confidence; each such merge is recorded as an AI correction the user can undo. This follows TopicGPT's generate, assign and merge loop.

### 4. Compile (AI)

- **Input:** topic title and description, its passages in date order (id, note title, date, text), the previous page (so wording and headings stay stable instead of churning on every small edit), and the user's corrections for this topic.
- **Output (JSON schema):**

  ```ts
  type TopicPage = {
    summary: Line[];                              // 1 to 5 sentences
    sections: { heading: string; lines: Line[] }[];
  };
  type Line = {
    text: string;                                 // inline markdown only
    kind: "text" | "bullet" | "todo" | "quote";
    sources: string[];                            // passage ids, at least one
  };
  ```

- **Validation in code, every line:**
  1. at least one source, and every source is a passage of this topic;
  2. **exact tokens:** every number, date, amount, email, URL, `#tag` and `@handle` in the line appears word for word in one of its cited passages. This keeps the spec's promise that exact matches always work, and catches the most harmful kind of made-up detail;
  3. no raw HTML, and links only to URLs present in the cited passages.

  A failing line is dropped. If more than 10% of lines fail, the compile is retried once with higher reasoning, then once on the fallback provider. If that still fails, the previous page stays and is marked stale. A user never sees an unvalidated page.
- **Sections the AI doesn't write:** the web app renders **Open tasks** (task notes among this topic's sources, with age on the list from #340's `listedAt`) and **Sources** (the notes behind the page, with dates) itself, from data it already holds. They are always current, even between rebuilds.
- **Big topics:** if a topic's passages pass about 40k tokens, compile per section and cache each section by the hash of its passage set, then write the summary over the section results. A 1M-token context fits more, but quality drops on very long inputs, and smaller calls retry cheaply.

### 5. Store

The worker writes the page and passage references to `users/{uid}/topics/{topicId}` in one write per changed topic. See [Data model](#data-model).

## When views are recalculated

| Event | What happens | Delay |
|---|---|---|
| Note content changes (editor, MCP, sync, import) | Queue marker, debounced build of the changed notes and every topic they touch | **2 min after the last change, at most 10 min after the first unbuilt one** |
| Pin or tag-pin toggled | Nothing: not a content change | none |
| Note deleted, archived, or given the exclusion tag | Its passages leave their topics; those topics recompile | same debounce |
| User opens Topics mode with changes pending | Build now; affected rows show "updating" | immediate |
| User asks to rebuild a topic | Recompile that topic from its current passages | immediate |
| User correction (move, remove, merge, rename, dismiss) | Shown at once in the web app; the one or two affected topics recompile | immediate, no debounce |
| Prompt version or model changes | Every page's input hash changes; pages recompile in the background, throttled, oldest first, old page shown until then | hours |
| Free tier after the trial (once billing exists) | Weekly scheduled build per user, spread over the night in the user's time zone; existing pages stay readable | weekly |

**Why not every save:** the editor writes every 500 ms while typing. Rebuilding on each write would cost about a hundred times more and make the page change under the reader. **Why not a fixed interval:** an interval rebuilds when nothing changed and lags when something did. Idle time with a maximum wait tracks how people write.

**How the debounce works:**

1. A Firestore `onDocumentWritten` trigger on `users/{uid}/notes/{noteId}` compares a hash of the old and new content and returns if it is unchanged. It skips users who haven't turned Topics on (the flag is cached in memory for a minute to save reads).
2. It writes `users/{uid}/topicsQueue/{noteId}` with `changedAt` (one small document per note, so typing never hammers one hot document), and enqueues a Cloud Tasks job through a Firebase task queue function with id `${uid}-${floor(now / 120 s)}` and a 120 s delay. A second enqueue in the same window fails with `functions/task-already-exists`, which the trigger ignores. That is the de-duplication.
3. When the job runs, if the newest `changedAt` is under two minutes old and the oldest under ten, it re-enqueues itself and stops. Otherwise it builds.
4. One build per user at a time: the job takes a lease on `users/{uid}/topicsMeta/state` in a transaction; a second job finds the lease and re-enqueues.
5. Triggers and tasks are both at-least-once and unordered, so the build is idempotent: every step is keyed by content hashes. A queue marker is deleted only if its `changedAt` is unchanged since the build read it, so an edit that lands mid-build is not lost.

Queue settings to start from: `maxConcurrentDispatches` sized to the provider's rate limit, five attempts with backoff, and a 15-minute dispatch deadline (Cloud Tasks allows 15 s to 30 min). Backfills use a separate, slower queue so a new user's first build never delays live rebuilds.

## Caching

| Layer | Key | Saves |
|---|---|---|
| Trigger | hash of old and new content | No work for pin toggles or saves that change nothing |
| Blocks | block hash | Unchanged text is never re-chunked |
| Passages | passage id and text hash | Unchanged passages keep their topics without a model call |
| Topic input | `inputHash` = hash of (passage ids and text hashes, corrections version, prompt version, model id) | Unchanged topics are never recompiled; duplicate jobs do nothing |
| Big-topic sections | hash of the section's passage set | Only changed sections recompile |
| Provider prompt cache | stable prefix: instructions, then catalog, then per-call text | Cached input billed at 5% on DeepInfra |
| Web app | finished pages in Firestore, read through the app's existing offline persistence | Topics mode opens instantly and offline; reading never calls a model |

Nothing is cached at the provider beyond its in-memory prefix cache: zero data retention, no batch files, no stored prompts.

### What invalidates what

| Change | Passages | Assignments | Pages |
|---|---|---|---|
| Edit inside one passage | that passage | that passage | its topics |
| New text at the end of a running note | new passages only | new passages only | topics they join |
| Correction | none | the corrected passage | 1 or 2 topics |
| Topic merged or renamed | none | none (alias map) | the merged topic |
| Topic dismissed | none | its passages reassigned | topics that gain them |
| Prompt or model change | none | none | all, throttled |
| Topics turned off | all deleted | all deleted | all deleted |

## Data model

Topics adds collections under the user; the note schema does not change.

| Path | Written by | Read by | Contents |
|---|---|---|---|
| `users/{uid}/topics/{topicId}` | worker | web app | `title`, `titleBy` (`ai` or `user`), `description`, `status` (`forming`, `active`, `dismissed`, `merged`), `mergedInto`, `page` (TopicPage), `passageRefs` (`[{ id, noteId, start, end }]`), `sourceNoteIds`, `stale`, `compiledAt`, `inputHash`, `model`, `provider`, `promptVersion`, `createdAt`, `updatedAt` |
| `users/{uid}/passages/{passageId}` | worker | worker | `noteId`, `start`, `end`, `blockHashes`, `textHash`, anchor (`head`, `tail`, `prefix`, `suffix`, 32 characters each), `subject`, `topics` (`[{ topicId, primary, confidence, by }]`), `builtAt` |
| `users/{uid}/topicCorrections/{id}` | web app (validated); worker for AI merges | both | `kind` (`move`, `remove`, `merge`, `rename`, `dismiss`), `passageId`, `fromTopicId`, `toTopicId`, `topicId`, `title`, `by`, `createdAt`, `undoneAt` |
| `users/{uid}/topicsQueue/{noteId}` | trigger | worker | `changedAt`, `deleted` |
| `users/{uid}/topicsMeta/settings` | web app (validated) | both | `enabled`, `enabledAt` |
| `users/{uid}/topicsMeta/state` | worker | web app | `lastBuiltAt`, `buildStatus`, `leaseUntil`, `pending`, `tokensToday`, `pausedUntil` |

- **Passages store no copy of note text.** They hold offsets and a hash; the worker slices the note when it compiles. Less duplicated personal text, and deleting a note leaves nothing readable behind.
- **Jump to source** uses the same idea as Hypothesis's annotation anchoring: try the stored offsets and check the hash; else search for `head … tail` near the offset; else fuzzy-match with `prefix` and `suffix` (diff-match-patch); else open the note at the top with a short notice that the passage changed since the last rebuild.
- **Rules:** `topics`, `passages`, `topicsQueue` and `topicsMeta/state` are read-only to the owner (the worker uses the Admin SDK). `topicCorrections` and `topicsMeta/settings` accept owner writes that pass a closed `hasOnly` schema, like notes. The web app owns `firestore.rules`, so the rules ship with the web app before the worker needs them.
- **Size:** a topic document must stay under Firestore's 1 MiB limit. Cap a page at about 200 lines and move older detail into the big-topic section path.

## Search in Topics mode

- The search box runs the same `noteMatchesQuery` over each topic's page text and over the source text of its passages (the browser already holds every note, and `passageRefs` say which slice of which note belongs to the topic). A topic matches if either does.
- Each result row names the source notes that matched, so a remembered word always leads back to the original.
- One shortcut re-runs the current query in the other mode.
- Fuzzy and SQL search arrive with the search work in the product-direction proposal, for both modes at once, keeping the spec's consistency rule.

## Corrections

The spec asks how corrections are shown and undone. Proposed:

- **Actions on a topic page,** by key like everything else (keys to be picked with `reservedShortcuts.test.ts`): move the selected line's passage to another topic (a picker like the task-move overlay), remove it from this topic, rename the topic, merge it into another, dismiss it.
- **Instant:** the web app applies the correction to what it shows at once, writes a `topicCorrections` document, and the worker recompiles the affected topics within seconds.
- **Shown:** a line the user placed carries a small "placed by you" mark in its detail; the topic footer says "2 corrections" and opens the list.
- **Undone:** `⌘Z` right away, joining the app's existing undo stack, or later from the corrections list, which sets `undoneAt`. AI merges from the consolidation pass appear in the same list and undo the same way.
- **Kept:** because code applies corrections after every model call, they survive every rebuild, model change and prompt change.

## Privacy, security and limits

- **Opt-in.** Topics stays off until the user turns it on. The first visit to Topics mode says, in plain words, what is sent, to which provider, that nothing is stored or used for training there, and how to exclude notes. This follows the product rule "don't look, don't be evil". No note leaves the app for an AI model without that yes.
- **What is sent:** passage text, note titles and dates, and topic titles. Never the user's id or email; requests carry an opaque id.
- **Exclusions:** notes with the exclusion tag are never sent. Archived notes are not compiled.
- **Deletion:** deleting a note removes its passages and recompiles the topics it fed. Turning Topics off deletes topics, passages, corrections and queue documents within minutes.
- **Privacy policy:** the provider is a sub-processor and goes into the policy tracked in #330, with its data processing terms on file.
- **Prompt injection:** note text is untrusted (shared text, saved AI chats, MCP writes). The model has no tools and can't act; its output is schema-checked JSON rendered as text; every line must cite a passage and pass the exact-token check. The worst an injected note can do is distort that same user's pages, visibly, with sources. Injection payloads are part of the eval set, as OWASP's prompt injection guidance recommends.
- **Cost limits:** a per-user daily token budget (start around ten times the heavy-writer estimate); past it, live builds pause until the next day and the Topics list says so. A global daily spend cap with alerts at 50, 80 and 100%, and a kill-switch parameter.
- **Monitoring:** per build, log tokens, latency, lines dropped by validation, retries and fallbacks, never note text. Errors go to Sentry under the spec's existing rule that note content never leaves the device in error events. Alert on a rising drop or fallback rate.

## Evaluation gate

Before launch, and again on every model or prompt change:

- **Data:** 30 to 50 synthetic accounts, never real notes. A long running note, many short notes, task lists, meeting notes, client names that overlap, checklists and tables (structured notes were a Mem complaint), several languages, and injection payloads, all hand-labelled with the right topics.
- **Measures:** assignment precision and recall; topics per 100 passages (sprawl); citation validity (must be 100% after validation); share of lines dropped; faithfulness judged by a stronger model plus human spot checks; how much a page changes after a one-line edit (stability); p95 build time; cost per build.
- **Candidates:** Qwen4-35B-A3B, Qwen3.8-27B, and Qwen4-Max as the quality ceiling (synthetic data only, so Alibaba's retention doesn't matter here). The winner on faithfulness and assignment ships.

## Cost per active user

Assumptions for a **heavy writer**: 12 builds a day; per build one chunk call (2.5k tokens in, 0.3k out), one assign call (7.5k in with a 100-topic catalog, 0.4k out) and two topic compiles (9k in, 2.2k out each including reasoning). That is about 336k tokens in and 61k out per day. A **typical user** is a quarter of that. Cached-prefix discounts are ignored, so these are upper bounds.

| Model (host, price per M tokens in / out) | Heavy writer, per month | Typical, per month | First backfill of 500 notes |
|---|---|---|---|
| **Qwen4-35B-A3B** (DeepInfra, $0.06 / $0.36) | **$1.27** | **$0.32** | $0.14 |
| Qwen3.8-27B (DeepInfra, $0.15 / $1.875) | $4.95 | $1.24 | about $0.55 |
| Qwen4-Max (Alibaba, $1.50 / $4.50) | $23.40 | $5.85 | about $2.70 |

- **Weekly free tier** (one build a week): about $0.06 per month on Qwen4-35B-A3B.
- **Firebase** (trigger runs, queue writes, tasks, page writes): a few cents per heavy user per month.
- **Against pricing:** the proposed founding-member price is $30 a year, about $2.50 a month. On Qwen4-35B-A3B a heavy writer costs about half of that; on Qwen3.8-27B about twice that; on Qwen4-Max about nine times. The eval result therefore matters for pricing too.

## Where the code goes

| Repo | What |
|---|---|
| `notedude-core` (shared, public) | Block splitter, hashing, passage anchoring and re-anchoring, corrections reducer, `TopicPage` schema (zod) and line validator including the exact-token check. Pure functions, used by both the worker and the web app. |
| `notedude_mcp` (private) | The worker: Firestore trigger, task queue function, `topicsBuildNow` callable, weekly and consolidation schedules, the `TopicModel` port with its OpenAI-compatible adapter, prompts. Ships dark behind a `TOPICS_ENABLED` parameter. Secrets `DEEPINFRA_API_KEY` and `TOGETHER_API_KEY` in Secret Manager in each project. The trigger must run in a region that matches the PROD Firestore location still being chosen. |
| `notedude2` (web app, public) | Topics mode: list, read-only page, jump to source, Open tasks and Sources sections, corrections, search, opt-in screen, Firestore rules for the new collections, and the `spec.md` sections once decided. |
| Later | Read-only MCP tools (`list_topics`, `get_topic`), so AI clients can use topic pages, which fits "their hard drive". Voice capture in `notedude_mobile`. |

## Phasing

1. **Eval harness and core library.** Synthetic data, `notedude-core` functions with unit tests, model comparison. No UI.
2. **Worker in DEV.** Rules first (web app), then trigger, queue, pipeline and validation, tested with a fake model port and the emulators. Founder dogfoods with Topics turned on.
3. **Topics mode, read-only.** List, page, jump to source, opt-in.
4. **Corrections.**
5. **Search in Topics mode.**
6. **Tiers** (weekly builds for free users) once billing exists (#173).
7. **Scale-ups:** embeddings for large catalogs, MCP topic tools, mobile voice.

Each phase starts with its `spec.md` section and tests, per `CLAUDE.md`.

## Answers to the open questions

These are recommendations for the founder to accept or change.

| Open question | Recommendation |
|---|---|
| What triggers a rebuild for paid users? | Idle debounce: 2 minutes after the last change, at most 10 minutes after the first unbuilt one, plus an immediate build when Topics mode opens with changes pending, and immediately after a correction. Not every save, not a fixed interval. |
| Can a passage belong to several topics? | Yes, up to three, one of them primary. A meeting note about a client and a project belongs to both. More than three dilutes pages. |
| Does the user approve new topics? | No approval queue, which would bring filing back. The AI creates topics, but a topic stays hidden until two passages from two notes support it, then shows a "new" badge. Dismissing one is a single key and its title is never proposed again. |
| How are corrections shown and undone? | A "placed by you" mark per line, a corrections list per topic, `⌘Z` right away or undo from the list later. See [Corrections](#corrections). |
| Which model and provider, and cost per active user? | Qwen4-35B-A3B on DeepInfra with Together as fallback, about $1.30 per month heavy and $0.30 typical, subject to the eval gate. |
| Name for the long running note | Product naming, not architecture. Left open. |
| *(new)* Opt-in? | Yes: nothing is sent to a model until the user turns Topics on. |
| *(new)* Before or after billing? | #173 makes everything free at launch. If Topics ships first, everyone gets live rebuilds under the per-user budget; the weekly tier waits for billing. |
| *(new)* Archived notes in topics? | Kept as passages but not compiled, so unarchiving restores them without a model call. |

## Risks

| Risk | Mitigation |
|---|---|
| Wrong or over-eager filing (Mem's reputation) | Support threshold for new topics, citations on every line, corrections that always win, consolidation pass, eval measures for sprawl |
| Made-up details | Exact-token check, dropped lines, previous page kept on failure |
| Provider outage | Fallback host with the same weights; otherwise pages stay readable and marked stale |
| Model retired (Vertex retired its Qwen models about 14 months after adding them) | Open weights on two hosts, self-hosting as the exit, model id on every page, tested recompile path |
| Cost runaway or abuse | Per-user budget, global cap with alerts, kill switch, separate backfill queue |
| Privacy perception | Opt-in, zero-retention hosts, exclusion tag, no stored text in passages, full delete on opt-out, privacy policy |
| Pages changing under the reader | Previous page in the compile prompt, debounce, stability measured in the eval |

## Related issues

- #341: tracking issue for this proposal.
- #340: read "Topics" as a task's other tags before this spec existed. Its tasks view (summaries, age on the list) is still useful on its own and could be renamed "Tasks view". Its `listedAt` field feeds the Open tasks section here.
- #173 billing, #330 privacy policy, #222 Sentry, #312 command palette, #307 task list names, #313 Notion integration.

## Sources

Models and providers:

- [Alibaba Cloud Model Studio: newly released models](https://www.alibabacloud.com/help/en/model-studio/newly-released-models) (Qwen4-Max 16 Nov 2026, Qwen4-35B-A3B 4 Dec 2026, Qwen3.8-Flash)
- [Alibaba Cloud Model Studio: model prices](https://www.alibabacloud.com/help/en/model-studio/model-pricing)
- [Alibaba Cloud Model Studio: data retention policy](https://www.alibabacloud.com/help/en/model-studio/data-retention-policy)
- [Qwen on Wikipedia](https://en.wikipedia.org/wiki/Qwen) (release timeline to Sept 2026)
- [DeepInfra: Qwen4-35B-A3B overview](https://deepinfra.com/blog/qwen4-model-overview) (architecture, `reasoning_effort`, sampling, price)
- [The Decoder: Qwen4-35B-A3B release](https://the-decoder.com/alibabas-new-open-qwen-model-runs-tasks-for-0-55-roughly-6x-cheaper-than-its-predecessor/)
- [OpenRouter: Qwen4 35B A3B providers](https://openrouter.ai/qwen/qwen4-35b-a3b), [Qwen3.8 27B providers](https://openrouter.ai/qwen/qwen3.8-27b), [comparison](https://openrouter.ai/compare/qwen/qwen3.8-27b/qwen/qwen4-35b-a3b)
- [Pydantic: Qwen4-35B-A3B structured output benchmark](https://pydantic.dev/models/list/qwen4-35b-a3b/structured_output/)
- [User-run instruction-following comparison, Qwen4-35B-A3B vs Qwen3.8-27B](https://yomotherboard.com/question/how-do-qwen4-35b-a3b-and-qwen3-8-27b-compare-at-following-instructions/) (one setup, treat as a hint)
- [Artificial Analysis: Qwen3.8 2.4T A95B providers](https://artificialanalysis.ai/models/qwen3-8-2-4t-a95b/providers)
- [DeepInfra data privacy](https://docs.deepinfra.com/account/data-privacy), [DeepInfra structured outputs](https://docs.deepinfra.com/chat/structured-outputs)
- [Together AI zero data retention](https://docs.together.ai/docs/zero-data-retention), [Together structured outputs](https://docs.together.ai/docs/inference/chat/structured-outputs.md), [Together batch inference](https://docs.together.ai/docs/inference/batch/overview), [Together Qwen models](https://www.together.ai/models-providers/qwen)
- [Vertex AI shutdowns, October 2026](https://www.developersdigest.tech/blog/vertex-ai-shutdowns-october-2026), [models.dev: Vertex MaaS models retired 2026-10-21](https://github.com/anomalyco/models.dev/pull/14859), [Vertex AI open models now GA (2025)](https://discuss.google.dev/t/now-ga-openais-gpt-oss-qwen3-models-on-vertex-ai-as-open-model-apis/253945), [Vertex AI zero data retention](https://docs.cloud.google.com/vertex-ai/generative-ai/docs/vertex-ai-zero-data-retention)
- [Amazon Bedrock Qwen model cards](https://docs.aws.amazon.com/bedrock/latest/userguide/model-cards-qwen.html)
- [AI hallucination rates and benchmarks, 2026](https://suprmind.ai/hub/ai-hallucination-rates-and-benchmarks/)

Firebase and Google Cloud:

- [Firestore triggers: at-least-once, unordered](https://firebase.google.com/docs/functions/firestore-events.md)
- [Task queue functions](https://firebase.google.com/docs/functions/task-functions.md.txt), [firebase-admin `TaskOptions.id` de-duplication](https://cdn.jsdelivr.net/npm/firebase-admin@13.8.0/lib/functions/functions-api.d.ts)
- [Cloud Tasks: duplicates and ordering](https://docs.cloud.google.com/tasks/docs/common-pitfalls)
- [Firestore vector search](https://firebase.google.com/docs/firestore/vector-search.md.txt)

Method:

- [TopicGPT: prompt-based topic modelling (NAACL 2024)](https://arxiv.org/html/2311.01449v2)
- [Hypothesis: fuzzy anchoring](https://web.hypothes.is/blog/fuzzy-anchoring/)
- [OWASP LLM prompt injection prevention cheat sheet](https://cheatsheetseries.owasp.org/cheatsheets/LLM%5FPrompt%5FInjection%5FPrevention%5FCheat%5FSheet.html)
- [Mem review, one year on](https://dev.to/pickuma/mem-review-ai-organized-notes-one-year-on-4h83)
