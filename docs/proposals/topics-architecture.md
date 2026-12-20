# Proposal: Topics architecture (December 2026)

> **Not part of the spec.** This is a design proposal for [`topics.md`](topics.md). Nothing here is built or decided, and no test should cover it yet. Tracking issue: #341. Research was done on 2026-12-20; prices and model availability change often, so recheck the [sources](#sources) before building.

## Summary

- **Model:** Gemini 3.5 Flash-Lite (Google, released 21 Jul 2026) for all three AI steps, the founder's choice on 2026-12-20 after comparing it with Gemini 3.8 Flash and hosted Qwen. It scores 36 on the Artificial Analysis Intelligence Index, against 52 to 59 for 3.8 Flash and 25 for the best open Qwen. The model id is a setting; 3.8 Flash is the fallback for failed validations and the upgrade path if the eval shows Flash-Lite's pages fall short.
- **How it runs:** the Gemini API on **Vertex AI** (Google Cloud's AI service, inside the same Firebase project), called from the Topics worker in Cloud Functions with the functions' own service account. No API key, no new vendor, same bill. Firebase AI Logic is built for calls from the browser or phone, so it doesn't fit a background job that also runs on MCP and sync writes.
- **Pipeline:** a background worker in `notedude_mcp` (the existing Firebase Functions codebase) runs *split → chunk → assign → compile → validate → store*. Splitting is deterministic code; only changed text reaches the model.
- **When pages rebuild:** two minutes after the user stops changing notes, and at most ten minutes after the first unbuilt change while they keep writing. Opening Topics mode with pending changes builds at once. Not on every save: the editor saves every 500 ms while typing.
- **Caching:** content hashes at every step (block, passage, topic input), so unchanged text never goes to the model twice and duplicate jobs do nothing. Vertex AI's own prompt cache is turned off for privacy, so every model call pays full input price. The web app reads finished pages from Firestore with its offline cache, so reading Topics never calls a model.
- **Trust:** every compiled line must cite passages that exist, and numbers, dates, emails, URLs and tags in a line must appear word for word in its sources. Lines that fail are dropped, not shown. User corrections are applied in code after the model, so the model can never undo them.
- **Privacy:** Topics is opt-in, notes with an exclusion tag are never sent, and turning Topics off deletes everything it derived. Note text goes only to Google, which already stores every note; Google doesn't train on it, and Vertex AI's prompt cache is turned off. One thing remains: Google may log prompts to detect abuse under its Cloud terms, which the privacy policy must say. Notes themselves are never written by the worker.
- **Cost:** on Gemini 3.5 Flash-Lite, about **$2 per month for a typical user and $8 for a heavy writer**. 3.8 Flash would be about $8 and $32 from January 2027; hosted Qwen about $0.30 and $1.30. A typical user fits under the proposed founding-member price (about $2.50 a month); a heavy writer doesn't, so per-user budgets still matter.

## Contents

- [What exists today](#what-exists-today)
- [Model and provider](#model-and-provider)
- [Pipeline](#pipeline)
- [When views are recalculated](#when-views-are-recalculated)
- [Caching](#caching)
- [Data model](#data-model)
- [Topics mode in the web app](#topics-mode-in-the-web-app)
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

> **Decision history:** the first draft of this proposal (2026-12-20) recommended Qwen4-35B-A3B on DeepInfra, as the spec suggested a hosted Qwen model. The same day the founder chose Gemini Flash on Google Cloud, deployed the simplest way, ideally through Firebase, and then, after seeing the price difference, **Gemini 3.5 Flash-Lite** over 3.8 Flash. The Qwen research stays below as the documented alternative.

### Decision: Gemini 3.5 Flash-Lite on Vertex AI, called from Cloud Functions

**Model: Gemini 3.5 Flash-Lite** (`gemini-3.5-flash-lite`) for all three AI steps, chosen by the founder on 2026-12-20. **Fallback: Gemini 3.8 Flash** in the same project, used only for a compile that still fails validation after a retry, and as the upgrade path.

- **Quality:** Artificial Analysis Intelligence Index 36, against 52 to 59 for 3.8 Flash and 25 for Qwen4-35B-A3B. About 350 output tokens per second, the fastest of the three. The eval measures how much the lower score costs in filing accuracy and page faithfulness; the line checker catches made-up details whichever model writes the page.
- **Settings:** thinking levels are `MINIMAL` (the default), `LOW`, `MEDIUM` and `HIGH`. Use `MINIMAL` for chunk and assign, `LOW` for compile, raised to `MEDIUM` on a validation retry. Request structured output with a response schema, and still validate, because output can be cut off at the token limit. 1M-token context, up to about 66k output tokens.
- **Price:** $0.30 / $2.50 per million tokens in / out on the global endpoint, 10% more on a regional one ($0.33 / $2.75); Flex and batch at half. See [Cost per active user](#cost-per-active-user).
- **Region:** Google's locations page lists the model for the global endpoint and the US regions; confirm `us-central1` (or the PROD Firestore region) when Vertex AI is turned on, and use the global endpoint only if the region lacks it.
- **Lifecycle:** Google retires Gemini versions on Vertex AI (2.5 Pro, Flash and Flash-Lite were shut down on 20 Oct 2026, with 3.x replacements named). Plan an upgrade about once a year: the model id is configuration, recorded on every page, and the eval reruns before each switch.

**How it is called.** The worker uses the `@google/genai` SDK in Vertex AI mode, authenticated as the Cloud Functions service account. It calls the regional endpoint in the same region as Firestore, so processing stays there; the global endpoint is 10% cheaper but may run anywhere.

| Way to call Gemini | Fit | Why |
|---|---|---|
| Firebase AI Logic | No | Client SDKs for web and mobile apps. Topics runs in the background on every note write, including MCP and sync writes when no app is open. Using it would mean the browser sends note text and writes topic pages itself. |
| Genkit in Cloud Functions | Not needed now | Firebase's server-side AI framework. Its monitoring records every step's inputs and outputs by default (`disableLoggingInputAndOutput: false`), which would put note text into Google Cloud logs unless turned off. The pipeline is three calls with fixed schemas and doesn't need a framework. Its dev tools could help the eval later. |
| **Gemini API on Vertex AI from Functions** | **Yes** | One small adapter behind a new `TopicModel` port (next to the existing `AiProcessor` port), no API key or secret (IAM only), same project and bill as Firebase, regional processing, and half-price batch jobs for the weekly free tier. |

### One-time setup per Firebase project (DEV and PROD)

1. Turn on the Vertex AI API (`aiplatform.googleapis.com`). The CI deploy account can't enable APIs, so this is one Cloud Shell line or one console click.
2. Give the Cloud Functions runtime service account the Vertex AI User role (`roles/aiplatform.user`).
3. Turn off Vertex AI's prompt cache for the project: one `cacheConfig` call with `disableCache: true`, which needs the Vertex AI Administrator role once.

There is no API key, no secret and no new vendor account. Usage bills to the project's existing Blaze plan.

### Data handling on Vertex AI

| Question | Answer |
|---|---|
| Who sees note text | Google only. Google already stores every note in Firestore under the same Google Cloud terms, so no new company is added. |
| Training | "Google won't use your data to train or fine-tune any AI/ML models without your prior permission or instruction." |
| Prompt cache | In-memory and durable caching are on by default, deleted within 24 hours. Turned off in setup step 3. |
| Request and response logging | Off by default; stays off. |
| Abuse monitoring | Google may log prompts to detect abuse under the Google Cloud Terms of Service. Google's zero-retention page describes no opt-out for Gemini. This is the one remaining retention and goes into the privacy policy (#330). |
| Location | Regional endpoint in the Firestore region. |
| Safety filters | The adjustable harm filters are off unless a request turns them on; the worker sets them off explicitly. Built-in protections against child exploitation, cyberattacks and weapons can't be turned off, and responses that would reveal sensitive personal numbers (account numbers, national ids) are blocked. |

**Handling blocked calls.** Before sending, code masks card numbers (Luhn-checked), IBANs and national-id patterns, so they never leave and pages never show them. If a call is still blocked, the topic compiles without that passage and the page shows a visible line, "one passage couldn't be summarised", that links to it. Nothing goes missing silently.

### Fallback and alternatives

- **Automatic:** retry with backoff, then the other endpoint (global) or Gemini 3.8 Flash in the same project. If those fail too, the previous page stays, marked stale. There is no automatic fallback to another company, because that would send note text to a second sub-processor without the user knowing.
- **Documented alternative: Qwen** (research below). Same `TopicModel` port with an OpenAI-compatible adapter. About 25 times cheaper than Flash, lower on the quality index, and it adds a sub-processor and an API key. Switching is a configuration change plus a privacy policy update.
- **Later:** self-deploying an open model in Vertex AI Model Garden inside our own project. That pays for GPU endpoints around the clock, so it's only worth it at volume.

**Embeddings: not at launch.** A user's topic catalog fits in the prompt (300 topics at about 50 tokens each is 15k tokens). When a user passes about 300 topics, add a Vertex AI embedding model and Firestore vector search (up to 2048 dimensions, flat index, nearest-neighbour queries) to shortlist the 30 most likely topics per passage.

### Qwen alternative (research, December 2026)

#### Hosted Qwen options (December 2026)

There are two first-party ways to use Qwen, both run by Alibaba Cloud: **Model Studio** (the established API, with regional workspaces) and **Qwen Cloud** (a newer developer platform launched in Singapore on 26 May 2026). There are also independent hosts serving the open weights, and the big clouds.

**For the recommended model, Qwen4-35B-A3B:**

| Host | Price per M tokens, in / out | Stores prompts? | Trains on them? | Screens content? | Where inference runs | Measured speed |
|---|---|---|---|---|---|---|
| **Qwen Cloud** (Alibaba) | Pay-as-you-go or monthly Token Plan (per-model price not checked) | No: processed in memory; Responses API conversation links kept 7 days | No | **Yes, every request, can't be turned off.** Flagged input or output fails with HTTP 400 `data_inspection_failed` | Not documented (launched in Singapore) | Not measured separately |
| **Model Studio, Singapore** (International scope) | $0.06 / $0.36, cache hit $0.003 | **Yes, up to 30 days** by default. Zero retention only for enterprise customers through an account manager, and never for batch | No ("never uses your data for model training"; SOC 2 audited) | Content-security interceptions exist and are kept up to 2 years | Singapore, inference anywhere in the International scope (outside mainland China) | OpenRouter: 0.66 s latency, 100 tokens/s. Artificial Analysis, thinking on: 38 s to first answer token |
| **Model Studio, Virginia or Frankfurt** | $0.057 / $0.339 | Same as Singapore | No | Same as Singapore | Data stored in the region, but this model is offered only with **Global** scope, so inference can run outside the US or EU | Not measured separately |
| **DeepInfra** | $0.06 / $0.36, cached input 5% | No: not written to disk, content not logged | No | None at the host | US company; its privacy page doesn't state a location | OpenRouter: 0.32 s latency, 179 tokens/s. Artificial Analysis, thinking on: 14.7 s to first answer token |
| **Together AI** | Listed; price not checked | No: zero retention is the default for new organisations | No | None at the host | US company; location not stated | Not measured on these pages |

**Other options:**

| Option | Status |
|---|---|
| **Google Vertex AI** (our own cloud) | No managed Qwen. All four Qwen MaaS models (Qwen3-235B-2507, Qwen3-Coder-480B, Qwen3-Next-80B instruct and thinking) were **retired on 21 Oct 2026**; Google suggests self-deploying from Model Garden, which is the spec's deferred "self-host" path. |
| **Amazon Bedrock** | Qwen3 generation only (2025 models). A generation behind, and adds a second cloud's credentials. |
| **Closed Qwen models** (Qwen4-Max, 16 Nov 2026, $1.50 / $4.50; Qwen3.8-Flash, $0.15 / $0.47) | Alibaba only (Model Studio or Qwen Cloud). Used in the eval as the quality ceiling. |

#### Why not Alibaba's own hosting

Alibaba is a reasonable choice and isn't ruled out. Four things tip it to the independent hosts today:

1. **Stored prompts (Model Studio only).** Model Studio keeps prompts and responses for up to 30 days unless an enterprise zero-retention contract is in place. Qwen Cloud says it keeps nothing after the response, so this point does not apply to Qwen Cloud.
2. **Mandatory screening (both).** Qwen Cloud screens every input and output and can't be told not to; a flagged request simply fails. Model Studio keeps content its filter intercepts for up to 2 years. Notes are private writing: health, legal, money, relationships, fiction, politics. That is where filters misfire, and a note that fails would quietly never appear in its topic page, with nothing the user can do. The independent hosts don't screen. The model itself may still refuse or soften some topics, which the eval checks on every host.
3. **Speed.** On the same model, Alibaba's endpoint showed about half the throughput and twice the latency of DeepInfra on OpenRouter, and was 2.6 times slower to its first answer with thinking on in Artificial Analysis' runs.
4. **Location.** For this model, Model Studio's US and EU regions offer only Global scope, so inference can leave the region. Qwen Cloud doesn't document where inference runs.

**What Alibaba does better:** it is the only source of the closed Qwen models; as the model's maker it serves the reference weights (independent hosts may quantize, though one study found FP8 and NVFP4 within measurement noise for this model); it has the same price, explicit and implicit prompt caching, 1M free tokens, and a SOC 2 report.

**If Qwen is chosen later:** Qwen4-35B-A3B on DeepInfra, with Together as its fallback (same weights). Reasoning off for chunk and assign, low for compile, `response_format: json_schema` (strict), and no batch APIs, because batch inputs are written to disk (Together keeps batch files 7 days). Run the eval on the exact endpoints, since independent hosts may quantize. Apply for Model Studio's enterprise zero retention only if a closed Qwen model is needed.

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
    S -->|only changed blocks| C["2 Chunk<br/>Gemini, skip short notes"]
    C --> A["3 Assign to topics<br/>Gemini, catalog first"]
    A --> K["Apply user corrections<br/>in code, after the model"]
    K --> P["4 Compile affected topics<br/>Gemini, only if inputHash changed"]
    P --> V["Validate every line<br/>sources and exact tokens"]
    V -->|pass| D["5 Store pages<br/>users/{uid}/topics"]
    V -->|fail| R["retry, then fallback model,<br/>else keep old page, mark stale"]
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

- **Input:** the topic catalog first (id, title, one-line description, aliases from merges, three recent passage subjects), then up to 20 new or changed passages (subject, text, note title, date). The catalog comes first and stays the same between calls.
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

  A failing line is dropped. If more than 10% of lines fail, the compile is retried once at a higher thinking level, then once on the fallback model. If that still fails, the previous page stays and is marked stale. A user never sees an unvalidated page.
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

Queue settings to start from: `maxConcurrentDispatches` sized to the project's Vertex AI quota for the model, five attempts with backoff, and a 15-minute dispatch deadline (Cloud Tasks allows 15 s to 30 min). Backfills use a separate, slower queue so a new user's first build never delays live rebuilds.

## Caching

| Layer | Key | Saves |
|---|---|---|
| Trigger | hash of old and new content | No work for pin toggles or saves that change nothing |
| Blocks | block hash | Unchanged text is never re-chunked |
| Passages | passage id and text hash | Unchanged passages keep their topics without a model call |
| Topic input | `inputHash` = hash of (passage ids and text hashes, corrections version, prompt version, model id) | Unchanged topics are never recompiled; duplicate jobs do nothing |
| Big-topic sections | hash of the section's passage set | Only changed sections recompile |
| Model prompt cache | none | Vertex AI's cache is turned off for privacy (it keeps prompts up to 24 hours). The costs below assume no cache discount. |
| Web app | finished pages in Firestore, read through the app's existing offline persistence | Topics mode opens instantly and offline; reading never calls a model |

Nothing is cached at Google's side: Vertex AI caching is off and request logging stays off. The weekly tier's batch files live in our own project's storage and are deleted after each run.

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

**In plain terms: one document per topic.** Each topic is a single Firestore document holding its title and the whole finished page: summary, sections, and the source links on every line. It also lists the slices of notes it draws on (`passageRefs`), so the web app can search and jump to sources without reading anything else. The worker keeps one small document per passage for its own bookkeeping (offsets, hash, which topics it belongs to; never a copy of note text), and each correction is its own small document.

**Size:** Firestore caps a document at 1 MiB. A 200-line page with its sources is roughly 50 KB, and 2,000 passage references add about 120 KB, so a topic stays well under the cap. If a topic ever passes about 5,000 passage references, the references move to a subcollection.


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

## Topics mode in the web app

**Switching lists: `Shift+N` for Notes, `Shift+T` for Topics** (founder asked for N and T, 2026-12-20).

- Bare `t` can't be used: it already starts the task-list chords (`t i`, `t t`, `t n`, `t l`, `t d`, `t m`). Taking it would break all six, or make every `t` wait 1.5 seconds. Bare `n` is free but would leave the pair lopsided.
- `Shift+N` and `Shift+T` are unused in Idle and fit the app's existing capital-letter commands (`C`, `P`, `Y`, `D`, `E`, `I`). Chrome only reserves them with Ctrl held (`Ctrl+Shift+N`, `Ctrl+Shift+T`), which the app doesn't use.
- Like every bare-key command they work in Idle only; while editing or searching, letters type.
- Pressing the key for the list already showing does nothing.
- The search box keeps its query when the list changes, so switching lists re-runs the query in the other mode. That covers the spec's "one shortcut re-runs the current query in the other mode" without another key.
- The phone command keypad gets `N` and `T` keys.
- `reservedShortcuts.test.ts` and the help overlay list both keys before any code lands.
- **Open (#343):** the founder may rethink the task-list shortcuts (2026-12-20). If the task chords move off bare `t`, for example alongside #307's new list names, the switch becomes plain `N` and `T`.

**List rows:** topic title, the first summary sentence, number of source notes, a "new" badge for topics that just appeared, and the last rebuild time in the row's detail. The task chords still work in Topics mode and, by the consistency rule, narrow the list to topics whose sources carry that task tag.

**Updating, never blank:**

- Opening the Topics list with changes pending starts a build right away. The stored pages show at once.
- Topics being rebuilt carry a small "updating" mark on their row, and the mode line (the app's home for passing hints) says, for example, "updating 3 topics". Both clear when the build lands, usually within seconds.
- A page that updates while being read changes in place and keeps the reader at the same section. The list doesn't reorder under the user: rows keep their places until the user leaves the list and comes back.
- If a build failed or the daily budget paused it, the row says "may be out of date" and the page header gives the last rebuild time. A key to rebuild one topic by hand is left to the design review (bare `r` already starts the report-issue chord).

## Search in Topics mode

- The search box runs the same `noteMatchesQuery` over each topic's page text and over the source text of its passages (the browser already holds every note, and `passageRefs` say which slice of which note belongs to the topic). A topic matches if either does.
- Each result row names the source notes that matched, so a remembered word always leads back to the original.
- Switching lists with `Shift+N` / `Shift+T` keeps the query, so it re-runs in the other mode.
- Fuzzy and SQL search arrive with the search work in the product-direction proposal, for both modes at once, keeping the spec's consistency rule.

## Corrections

The spec asks how corrections are shown and undone. Proposed:

- **Actions on a topic page,** by key like everything else (keys to be picked with `reservedShortcuts.test.ts`): move the selected line's passage to another topic (a picker like the task-move overlay), remove it from this topic, rename the topic, merge it into another, dismiss it.
- **Instant:** the web app applies the correction to what it shows at once, writes a `topicCorrections` document, and the worker recompiles the affected topics within seconds.
- **Shown:** a line the user placed carries a small "placed by you" mark in its detail; the topic footer says "2 corrections" and opens the list.
- **Undone:** `⌘Z` right away, joining the app's existing undo stack, or later from the corrections list, which sets `undoneAt`. AI merges from the consolidation pass appear in the same list and undo the same way.
- **Kept:** because code applies corrections after every model call, they survive every rebuild, model change and prompt change.

## Privacy, security and limits

- **Opt-in.** Topics stays off until the user turns it on. The first visit to Topics mode says, in plain words, what is sent, that it goes to Google's Gemini in the same Google Cloud project that already stores the notes, that Google doesn't train on it, and how to exclude notes. This follows the product rule "don't look, don't be evil". No note leaves the app for an AI model without that yes.
- **What is sent:** passage text, note titles and dates, and topic titles. Never the user's id or email; requests carry an opaque id.
- **Exclusions:** notes with the exclusion tag are never sent. Archived notes are not compiled.
- **Deletion:** deleting a note removes its passages and recompiles the topics it fed. Turning Topics off deletes topics, passages, corrections and queue documents within minutes.
- **Privacy policy:** Google is already the sub-processor for Firebase. The policy tracked in #330 adds Gemini on Vertex AI as a use and says that Google may log prompts for abuse monitoring.
- **Prompt injection:** note text is untrusted (shared text, saved AI chats, MCP writes). The model has no tools and can't act; its output is schema-checked JSON rendered as text; every line must cite a passage and pass the exact-token check. The worst an injected note can do is distort that same user's pages, visibly, with sources. Injection payloads are part of the eval set, as OWASP's prompt injection guidance recommends.
- **Cost limits:** a per-user daily token budget (start around ten times the heavy-writer estimate); past it, live builds pause until the next day and the Topics list says so. A global daily spend cap with alerts at 50, 80 and 100%, and a kill-switch parameter.
- **Monitoring:** per build, log tokens, latency, lines dropped by validation, retries and fallbacks, never note text. Errors go to Sentry under the spec's existing rule that note content never leaves the device in error events. Alert on a rising drop or fallback rate.

## Evaluation gate

Before launch, and again on every model or prompt change:

- **Data:** 30 to 50 synthetic accounts, never real notes. A long running note, many short notes, task lists, meeting notes, client names that overlap, checklists and tables (structured notes were a Mem complaint), several languages, and injection payloads, all hand-labelled with the right topics.
- **Measures:** assignment precision and recall; topics per 100 passages (sprawl); citation validity (must be 100% after validation); share of lines dropped; faithfulness judged by a stronger model plus human spot checks; how much a page changes after a one-line edit (stability); p95 build time; cost per build.
- **Candidates:** Gemini 3.5 Flash-Lite for all steps (the founder's choice, ships unless it fails the bar below); Gemini 3.8 Flash as the quality reference; Qwen4-35B-A3B on DeepInfra as the documented alternative. If Flash-Lite misses the bar on a step, that step moves to 3.8 Flash and the founder sees the cost change first.
- **Blocked calls:** count calls blocked by Gemini's built-in protections per 1,000 passages, with and without the number masking, on sensitive but ordinary notes (health, money, legal, fiction).
- **Where it runs:** the eval needs Vertex AI turned on in DEV and a service account. This cloud session has no Google credentials, so it runs in DEV after setup, or from the founder's Mac.

## Cost per active user

Assumptions for a **heavy writer**: 12 builds a day; per build one chunk call (2.5k tokens in, 0.3k out), one assign call (7.5k in with a 100-topic catalog, 0.4k out) and two topic compiles (9k in, 2.2k out each including reasoning). That is about 336k tokens in and 61k out per day. A **typical user** is a quarter of that. Vertex AI's prompt cache is off, so no cached-input discount applies; the counts themselves are upper bounds.

| Model (price per M tokens in / out, regional endpoint) | Heavy writer, per month | Typical, per month | First backfill of 500 notes |
|---|---|---|---|
| Gemini 3.8 Flash from 1 Jan 2027 ($1.65 / $8.25) | $31.80 | $7.95 | $3.63 |
| Gemini 3.8 Flash at the intro price until 31 Dec 2026 ($0.825 / $4.125) | $15.90 | $3.97 | $1.82 |
| Gemini 3.5 Flash-Lite for chunk and assign, 3.8 Flash for compile | $25.60 | $6.40 | about $3 |
| **Gemini 3.5 Flash-Lite for everything, the decision ($0.33 / $2.75)** | **$8.38** | **$2.09** | $0.95 |
| Qwen4-35B-A3B on DeepInfra, the alternative ($0.06 / $0.36) | $1.27 | $0.32 | $0.14 |

- **Compile dominates:** it is about two thirds of input and most of output, so if the eval moves only compile to 3.8 Flash, most of Flash's cost comes back.
- **Global endpoint:** 10% cheaper, but processing may leave the region.
- **Weekly free tier** (one build a week, Vertex AI batch at half price): about $0.76 per month on Flash, $0.21 on Flash-Lite.
- **Firebase** (trigger runs, queue writes, tasks, page writes): a few cents per heavy user per month.
- **Against pricing:** the proposed founding-member price is $30 a year, about $2.50 a month. On Flash-Lite a typical user costs a bit less than that and a heavy writer about three times as much. On 3.8 Flash it would be three and thirteen times. The per-user daily budget and the weekly tier for free users are the levers.

## Where the code goes

| Repo | What |
|---|---|
| `notedude-core` (shared, public) | Block splitter, hashing, passage anchoring and re-anchoring, corrections reducer, `TopicPage` schema (zod) and line validator including the exact-token check. Pure functions, used by both the worker and the web app. |
| `notedude_mcp` (private) | The worker: Firestore trigger, task queue function, `topicsBuildNow` callable, weekly and consolidation schedules, the new `TopicModel` port with its Vertex AI adapter (`@google/genai`), prompts. Ships dark behind a `TOPICS_ENABLED` parameter. No secrets: Vertex AI uses the functions' service account (the Qwen alternative would add a `DEEPINFRA_API_KEY` secret). The trigger must run in a region that matches the PROD Firestore location still being chosen. |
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
| Which model and provider, and cost per active user? | **Decided (2026-12-20):** Gemini 3.5 Flash-Lite on Vertex AI in the same Firebase project, called from Cloud Functions, with 3.8 Flash as fallback. About $2 per month typical and $8 heavy. |
| Name for the long running note | Product naming, not architecture. Left open. |
| *(new)* Opt-in? | Yes: nothing is sent to a model until the user turns Topics on. |
| *(new)* Before or after billing? | #173 makes everything free at launch. If Topics ships first, everyone gets live rebuilds under the per-user budget; the weekly tier waits for billing. |
| *(new)* Keys to switch lists? | `Shift+N` / `Shift+T` for now, because bare `t` starts the task chords. Plain `N` / `T` if the task shortcuts move (#343). |
| *(new)* Archived notes in topics? | Kept as passages but not compiled, so unarchiving restores them without a model call. |

## Risks

| Risk | Mitigation |
|---|---|
| Wrong or over-eager filing (Mem's reputation) | Support threshold for new topics, citations on every line, corrections that always win, consolidation pass, eval measures for sprawl |
| Made-up details | Exact-token check, dropped lines, previous page kept on failure |
| Vertex AI outage | Other endpoint or 3.8 Flash in the same project; otherwise pages stay readable and marked stale |
| Model retired (Google shut down Gemini 2.5 on Vertex AI on 20 Oct 2026) | Model id in configuration and on every page, eval rerun before each upgrade, tested recompile path, Qwen adapter as the exit |
| Model cost above subscription price | Flash-Lite by default, per-user daily budget, weekly tier for free users |
| Calls blocked by Gemini's built-in filters | Masking of account and id numbers before sending, visible "couldn't summarise" line, blocked-call rate in the eval |
| Cost runaway or abuse | Per-user budget, global cap with alerts, kill switch, separate backfill queue |
| Privacy perception | Opt-in, no new company sees notes, Vertex AI caching off, exclusion tag, no stored text in passages, full delete on opt-out, privacy policy that names abuse-monitoring logging |
| Pages changing under the reader | Previous page in the compile prompt, debounce, stability measured in the eval |

## Related issues

- #341: tracking issue for this proposal.
- #340: read "Topics" as a task's other tags before this spec existed. Its tasks view (summaries, age on the list) is still useful on its own and could be renamed "Tasks view". Its `listedAt` field feeds the Open tasks section here.
- #343: task-list shortcuts (decides plain `N` / `T` vs `Shift+N` / `Shift+T`).
- #173 billing, #330 privacy policy, #222 Sentry, #312 command palette, #307 task list names, #313 Notion integration.

## Sources

Gemini and Vertex AI:

- [Vertex AI generative AI pricing](https://cloud.google.com/vertex-ai/generative-ai/pricing) (Gemini 3.5 Flash-Lite, 3.8 Flash intro and 2027 prices, batch)
- [Vertex AI: Gemini 3.5 Flash-Lite model page](https://docs.cloud.google.com/gemini-enterprise-agent-platform/models/gemini/3-5-flash-lite) (model id, thinking levels), [Vertex AI locations](https://docs.cloud.google.com/vertex-ai/generative-ai/docs/learn/locations), [Requesty: Vertex 3.5 Flash-Lite](https://www.requesty.ai/models/vertex/gemini-3.5-flash-lite) (1M context, 66k output, Flex price), [tokencost: 3.5 Flash-Lite launch and price](https://tokencost.app/blog/gemini-3-5-flash-lite-price-increase) (21 Jul 2026, regional +10% from 1 Jul 2026)
- [Artificial Analysis: Gemini 3.8 Flash](https://artificialanalysis.ai/articles/gemini-3-8-flash), [Gemini 3.6 Flash and 3.5 Flash-Lite](https://artificialanalysis.ai/articles/gemini-3-6-flash-3-5-flash-lite-halving-time)
- [Vertex AI model versions and lifecycle](https://docs.cloud.google.com/vertex-ai/generative-ai/docs/learn/model-versions)
- [Vertex AI zero data retention](https://docs.cloud.google.com/vertex-ai/generative-ai/docs/vertex-ai-zero-data-retention) (training, caching, `cacheConfig`, abuse monitoring)
- [Vertex AI structured output](https://docs.cloud.google.com/vertex-ai/generative-ai/docs/multimodal/control-generated-output)
- [Firebase AI Logic](https://firebase.google.com/products/firebase-ai-logic.md.txt) (client SDKs), [AI Logic safety settings](https://firebase.google.com/docs/ai-logic/safety-settings?platform=android) (default off, built-in protections, SPII)
- [Genkit: advanced telemetry configuration](https://genkit.dev/docs/js/observability/advanced-configuration/) (inputs and outputs logged by default)

Qwen models and providers:

- [Alibaba Cloud Model Studio: newly released models](https://www.alibabacloud.com/help/en/model-studio/newly-released-models) (Qwen4-Max 16 Nov 2026, Qwen4-35B-A3B 4 Dec 2026, Qwen3.8-Flash)
- [Alibaba Cloud Model Studio: model prices](https://www.alibabacloud.com/help/en/model-studio/model-pricing)
- [Alibaba Cloud Model Studio: data retention policy](https://www.alibabacloud.com/help/en/model-studio/data-retention-policy)
- [Alibaba Cloud Model Studio: regions and deployment scopes](https://www.alibabacloud.com/help/en/model-studio/regions), [Qwen4-35B-A3B on Model Studio](https://www.alibabacloud.com/help/en/model-studio/qwen4-35b-a3b)
- [Model Studio: security certifications and privacy](https://help.aliyun.com/en/model-studio/privacy-notice), [Model Studio FAQ](https://www.alibabacloud.com/help/en/model-studio/faq-about-alibaba-cloud-model-studio), [Model Studio guardrail add-on](https://www.alibabacloud.com/help/en/model-studio/content-security)
- [Alibaba Cloud: Qwen Cloud launch](https://www.alibabacloud.com/blog/alibaba-cloud-launches-qwen-cloud-for-global-markets_603191), [Qwen Cloud: data during inference](https://docs.platform.qianwenai.com/developer-guides/security-compliance/zero-data-retention), [Qwen Cloud: content moderation](https://docs.platform.qianwenai.com/developer-guides/run-and-scale/safety), [Qwen Cloud: data security](https://docs.platform.qianwenai.com/developer-guides/security-compliance/data-security)
- [Artificial Analysis: Qwen4 35B A3B providers](https://artificialanalysis.ai/models/qwen4-35b-a3b/providers)
- [Spheron: FP8 and NVFP4 quantization of Qwen4-35B-A3B](https://www.spheron.network/research/qwen4-35b-a3b-quantization-mtp/)
- [Standard Compute: Alibaba Cloud data handling summary](https://standardcompute.com/providers/alibaba) (verified 2026-09-02)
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
