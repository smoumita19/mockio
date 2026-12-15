# Architecture

Mockio is a single-user mock-interview app that runs entirely on your own machine. A React UI talks to one Express server over a JSON API. The server holds the interview logic, calls Claude through the local Claude Code CLI, runs code with the installed language toolchains, transcribes speech with a local Whisper build, and stores everything in one JSON file.

This document explains how those pieces fit together and where to make changes. For setup and features, see the [README](../README.md).

## Tech stack

| Technology | Used for |
|---|---|
| React, Vite, TypeScript | The web interface |
| Express on Node.js | The server and its JSON API |
| AI providers: Claude Code CLI (default), Anthropic API (`@anthropic-ai/sdk`), Google Gemini API, any OpenAI-compatible endpoint | The AI interviewer, coach and grader, and question generation. Chosen in Settings; see [AI integration and fallback](#ai-integration-and-fallback). |
| Web Speech API (in the browser) | Speech-to-text for spoken answers and reading questions aloud |
| Browser audio recording | Measuring pace, pauses, pitch and volume for delivery feedback |
| whisper.cpp (local) | Accurate verbatim transcripts and filler-word counts from recordings |
| JDK, Python 3 and Node | Running coding answers against the tests |
| pdf.js (`pdfjs-dist`), `@napi-rs/canvas`, tesseract.js | Reading PDF text, rendering scanned pages and recognising their text, all locally; the canvas library also writes the PDF downloads |
| write-excel-file | The Excel file for a notes folder |
| CodeMirror | The code editor |
| JSON file (`data/db.json`) | Storing all data; there is no database server |
| Hand-written SVG | The trend charts |
| tsx | Running the TypeScript server directly, without a build step |
| End-to-end test script (`scripts/e2e-api.ts`) | Checking the whole app through its API |

## System overview

```mermaid
flowchart LR
  subgraph Browser
    UI["React UI<br/>web/pages/*"]
    Speech["Web Speech API<br/>speech-to-text, read-aloud"]
    Rec["Recorder<br/>WAV + voice metrics"]
  end

  subgraph Server["Express server - server/index.ts - 127.0.0.1:5174"]
    API["JSON API"]
    Engine["Interview engine<br/>server/engine/*"]
    Content["Seeded content<br/>server/content/*"]
    Store["JSON store<br/>server/store.ts"]
    Runner["Code runner<br/>server/codeRunner.ts"]
    Whisper["Whisper wrapper<br/>server/whisper.ts"]
  end

  subgraph Local["Local machine"]
    Claude["Claude Code CLI<br/>claude -p"]
    Tool["javac / java - python3 - node"]
    WCPP["whisper.cpp<br/>tools/whisper.cpp"]
    DB[("data/db.json<br/>data/audio/*.wav")]
  end

  Web(("Web<br/>WebSearch, WebFetch"))

  UI <--> API
  Speech --> UI
  Rec --> UI
  API --> Engine
  Engine --> Content
  Engine --> Store
  Engine --> Claude
  Claude -.->|fresh questions only| Web
  API --> Runner
  Runner --> Tool
  Engine --> Whisper
  Whisper --> WCPP
  Store --> DB
```

Everything except the optional web search stays on the machine. The server listens only on `127.0.0.1` and has no login, because it is built for one person on their own computer.

## Repository layout

| Path | What it holds |
|---|---|
| `shared/types.ts` | Types shared by server and UI: `Session`, `Turn`, `Feedback`, `ProgressItem`, `Settings`, and more. The data contract for the whole app. |
| `server/index.ts` | Express app: every API route, static file serving in production, Vite middleware in `--dev`. |
| `server/store.ts` | The persistence layer: in-memory collections flushed to `data/db.json`. |
| `server/engine/interview.ts` | Session lifecycle: start, answer, follow-up, hint, closing, end, grade, re-grade, retry. The largest module. |
| `server/engine/bank.ts` | Question selection and scoring, rubric resolution, job-description analysis, round sizes and timings. |
| `server/engine/generate.ts` | AI-written questions (with optional web search), coding-problem generation and validation, loop-from-JD suggestions. |
| `server/engine/claude.ts` | Finds the Claude CLI and calls it in JSON mode; extracts the JSON reply, tolerating stray braces and text around it. |
| `server/engine/demo.ts` | The rule-based interviewer and keyword grader used in demo mode and when an AI call fails. |
| `server/engine/progress.ts` | Progress items, spaced-repetition scheduling, the review queue and "Practice next". |
| `server/engine/delivery.ts` | Spoken-delivery scoring from recording metrics and Whisper output. |
| `server/engine/trends.ts` | Per-session scores, delivery metrics and per-skill hit rates over time. |
| `server/engine/resume.ts` | The resume: contact removal, AI extraction, checks, and `candidateBackground` for interview prompts. |
| `server/engine/notes.ts` | Notes folders, the PDF queue, AI note writing, quality checks, term matching. |
| `server/pdf.ts` | Text per page from a PDF, with OCR for scanned pages. |
| `server/engine/notesChat.ts` | Chat about a folder: picks passages, asks the model, checks its sources. |
| `server/engine/quiz.ts` | Quizzes from a folder: picks terms, writes and grades questions, schedules missed terms. |
| `server/engine/sources.ts` | Interviews on the resume, a notes folder or Study Hub questions: material for the question writer, and questions that need no AI. |
| `server/engine/study.ts` | Study Hub: confidence and review dates, imports with duplicate checks, and interviews on its questions. Never calls an AI. |
| `server/engine/stories.ts` | Story bank drafts from the resume. |
| `server/engine/roles.ts` | Custom role cleaning, which bank questions fit a role, and the job and level instructions for prompts. |
| `server/notesPdf.ts` | Notes and chat as PDF downloads. |
| `shared/studySearch.ts` | Study Hub search and filters, run in the browser. |
| `shared/markdown.ts` | Parses the Markdown subset used in chat answers, for the page and the PDF. |
| `server/excel.ts` | Builds the folder workbook and merges duplicate terms. |
| `server/codeRunner.ts` | Runs Java, Python and JavaScript solutions against a problem's tests. |
| `server/whisper.ts` | Finds the local whisper.cpp build and transcribes recordings. |
| `server/content/` | Seeded data: `questions.ts` and `questionsByRole.ts` (bank and customer briefs), `skills.ts` (rubric taxonomy), `coding.ts` and `codingByRole.ts` (problems and tests), `profiles.ts` (interview styles), `stories.ts` (starter stories), `study/` (Study Hub questions as Markdown) and `studyFiles.ts` (reads them). |
| `web/` | React UI built with Vite. `pages/` has one file per screen; `components/` has the code editor, design pad and trend charts; `api.ts` is the typed API client. |
| `scripts/e2e-api.ts` | End-to-end API test that starts the real server against a throwaway data folder. |
| `scripts/check-study-sources.ts` | Checks that every Study Hub source opens and contains the statements it is cited for. |
| `scripts/setup-whisper.sh` | One-time build of whisper.cpp and model download into `tools/`. |

Git ignores `data/`, `dist/`, `tools/` and `node_modules/`.

## The interview engine

### Session lifecycle

A `Session` moves through four phases. Every candidate turn goes through `submitAnswer`, which decides what happens next based on the phase and mode.

```mermaid
stateDiagram-v2
  [*] --> question: startSession
  question --> question: answer, then follow-up or coach note
  question --> question: next question
  question --> closing: last question done
  closing --> closing: first candidate question, interviewer replies
  closing --> wrapup: second candidate question
  question --> done: end early (partial)
  closing --> done: end round
  wrapup --> done: end round
  done --> done: re-grade
  done --> [*]
```

**Starting a session** (`startSession`):

1. `selectPlan` in `bank.ts` picks question ids from the seeded bank plus any saved AI-generated questions. A retry skips this and uses the one question it was given.
2. If fresh questions were requested, or a retest has run out of unused questions for its skill, `generateQuestions` writes new ones and they replace the plan. If generation fails, the session falls back to the bank and says so in the transcript.
3. For coding rounds, the starter code is chosen for the requested language.

**Question selection** scores each candidate question and takes the best, preferring different primary skills within a round. The score adds:

- a small random amount, for variety;
- a large boost for the target skill on drills and retests;
- skills and tags that match the job description;
- skills, tags and difficulty favoured by the interview style (profile);
- a boost for generated questions written for the target company;
- a penalty for questions used in the last 12 sessions.

### Modes

- **Mock:** after each answer, Claude decides whether to ask one follow-up or move on. Priorities: an unsupported claim, then an unexplained trade-off, then an uncovered rubric point. Feedback comes only at the end.
- **Coaching:** after each answer the coach writes a short note. A hint ladder goes nudge → pattern or focus area → strategy or structure → full explanation. The explanation is held back until the candidate has retried. All help is recorded and shown in the feedback.

### Grading

`endSession` waits up to five minutes for any pending Whisper jobs, then grades:

```mermaid
sequenceDiagram
  participant UI
  participant API as server/index.ts
  participant Eng as interview.ts
  participant C as Claude CLI
  participant P as progress.ts
  participant S as store

  UI->>API: POST /api/sessions/:id/end
  API->>Eng: endSession
  Eng->>Eng: wait for Whisper (max 5 min)
  Eng->>C: transcript + rubric + outlines + code/design + delivery metrics
  C-->>Eng: JSON: scores, rubric evidence, improvements,<br/>model answers, next actions, delivery
  Eng->>Eng: validate and merge with the rubric structure,<br/>fill gaps from the reference outline
  Eng->>P: applyFeedbackToProgress
  P->>S: create or update progress items,<br/>schedule the next review
  Eng->>S: save session
  API-->>UI: session + feedback
```

The grader's reply is never trusted as-is. Rubric points, skill ids, question ids and score ranges are checked against the seeded structure, and anything missing or invalid is replaced. In demo mode, or when the call fails, `demoGrade` grades the round by matching rubric keywords.

The grading prompt includes fairness rules: a short clarifying question is never penalised, and the candidate is judged on their own words rather than on the interviewer's paraphrase.

### AI integration and fallback

All model calls go through `callModel` in `server/engine/llm.ts`, which routes to the provider chosen in Settings and parses the JSON reply:

| Provider | Module | How it is called | Web search |
|---|---|---|---|
| Claude Code CLI (default) | `claude.ts` | `claude -p --output-format json`, no tools except WebSearch/WebFetch for fresh questions; uses the person's Claude login | WebSearch, WebFetch |
| Anthropic API | `providers/anthropic.ts` | Official TypeScript SDK; effort set per call; server-side refusal fallback on Opus/Sonnet 5.5 | `web_search` / `web_fetch` server tools |
| Google Gemini | `providers/gemini.ts` | REST `generateContent`; JSON mode except when grounding | Google Search grounding |
| OpenAI-compatible | `providers/openai.ts` | REST `/chat/completions`; presets for Groq, Cerebras, OpenRouter, GitHub Models, Mistral, Hugging Face, NVIDIA, Ollama and LM Studio; one saved key per service (`openai@<host>`) | None |

API keys live in the settings record in `data/db.json` or in environment variables (`GEMINI_API_KEY`, `OPENAI_COMPAT_API_KEY`, `ANTHROPIC_API_KEY`); a saved key takes priority. `server/settings.ts` strips them from every response to the browser and from exports. For getting and saving a key, see the [README](../README.md#getting-a-free-key-and-saving-it).

A reply that is not usable JSON is asked for once more, for every provider and every AI call.

Every AI call in the interview flow is wrapped in `withFallback`. If the session is in demo mode, or the call throws (including a provider rate limit) or returns unusable JSON twice, the matching rule-based function in `demo.ts` runs instead and the turn is labelled with its source (`ai` or `demo`). An interview never stops because of an AI failure.

| AI call | Where | Timeout | Fallback |
|---|---|---|---|
| Follow-up or move on | `submitAnswer` | 90 s | `demoFollowup` |
| Coach note | `submitAnswer` | 90 s | `demoCoachNote` |
| Hint | `requestHint` | 90 s | `demoHint` |
| Reply to closing questions | `submitAnswer` | 90 s | canned reply |
| Grade round | `aiGrade` | 240 s | `demoGrade` |
| Generate questions (web) | `generate.ts` | 300 s (coding 360 s) | session uses the bank |
| Generate questions (no web) | `generate.ts` | 150 s (coding 240 s) | session uses the bank |
| Write notes for a section, and rewrite weak ones | `notes.ts` | 300 s, 240 s | the PDF is paused and can be resumed |
| Separate overlapping questions | `notes.ts` | 240 s | the notes are kept as they are |
| Sort a resume into jobs and projects | `resume.ts` | 240 s | none: the error is shown, and the profile can be filled in by hand |
| Suggest a role from the resume | `resume.ts` | 90 s | none: the error is shown, and the role can be typed |
| Draft stories from the resume | `stories.ts` | 180 s | none: the error is shown; without a provider, drafts hold the first resume point and questions |
| Write quiz questions | `quiz.ts` | 180 s | questions made from the notes' definitions |
| Grade a written quiz answer | `quiz.ts` | 90 s | none: the error is shown and the answer is kept |
| Keywords for a large folder | `notesChat.ts` | 45 s | the words of the question |
| Chat answer | `notesChat.ts` | 180 s | none: the error is shown and the question is kept |
| Suggest loop from JD | `suggestLoop` | 90 s | `demoLoopSuggestion` |

### Fresh question generation

```mermaid
flowchart TD
  A["Request: role, round, count,<br/>company, JD, style, target skill"] --> B{"Web search on"}
  B -->|yes| C["Claude searches recent interview reports<br/>(max 4 searches, 2 page fetches)"]
  B -->|no| D["Claude uses the JD or its own knowledge"]
  C --> E["Claude writes questions in the bank's format:<br/>prompt, rubric skills + keywords, outline, sources"]
  D --> E
  E --> F{"Coding round"}
  F -->|no| G["Validate: skills limited to those<br/>allowed for the round"]
  F -->|yes| H["Run Claude's reference solution against its own tests<br/>in Java, Python and JavaScript"]
  H --> I{"Any language passed"}
  I -->|no| X["Reject the problem"]
  I -->|yes| J["Keep only the languages that passed"]
  G --> K[("Save to the questions collection")]
  J --> K
```

Generated questions use the same `Question` shape as the seeded bank, so rubric grading, progress tracking and retests work on them unchanged. Removing one in Settings only marks it `retired`, so old sessions that used it still render.

## Resume and profile

```mermaid
flowchart LR
  U["Resume PDF"] --> R["pdf.ts: text,<br/>then contact details removed"]
  R --> P["User checks<br/>and edits the text"]
  P --> A["AI sorts it into jobs,<br/>projects and skills"]
  A --> M["Mark values that do not<br/>match the text"]
  M --> D[("resume: draft")]
  D --> C["User corrects<br/>and saves"]
  C --> S[("resume: confirmed")]
  S --> B["candidateBackground():<br/>interview, grading and<br/>fresh-question prompts"]
```

The PDF is never written to disk, and nothing is saved or sent until the user has seen the text. Contact details are removed with patterns, both after reading and again before sending. Addresses vary too much to catch every one, which is why the user checks the text.

The AI is told to copy, not improve. `matcher` then marks a value if it has a number that is not in the resume, or too many unknown words. A draft is never used in interviews. `candidateBackground` joins the confirmed resume with the user's own notes and stays under about 6,000 characters, because it is sent with every interview turn.

### Story drafts

`stories.ts` asks for one story per resume entry that has none (`resumeEntryId`). A fact with a number that is not in that entry is dropped, and each missing part is stored as `(Fill in: question)`, which the UI shows as a question and the interviewer sees as "not written down yet". Starter examples nobody edited are removed.

## Interviews on the resume or notes

A session can have a `source`: the resume, or a notes folder. `sources.ts` gives the question writer the material, and the questions are marked with that source so they never appear in normal interviews. The source decides the round (`project` or `technical`), so grading works unchanged. If the AI fails, plain questions come from the notes' own questions or the resume entries, and the session says so. Progress items keep the source, so a retest asks something new from the same material; when a folder is deleted, its `notes-knowledge` items are no longer offered.

## PDF notes

```mermaid
flowchart LR
  U["Upload"] --> F[("data/notes/ID/<br/>source.pdf")]
  F --> R["pdf.ts: text per page,<br/>OCR for scanned pages"]
  R --> P[("pages.json")]
  P --> S["Split into sections<br/>of about 12,000 characters"]
  S --> A["AI writes terms"]
  A --> Q{"Full sentences,<br/>long enough?"}
  Q -->|no, once| A
  Q -->|yes, or still weak and marked| D[("notes collection")]
  D --> O["After the last section:<br/>replace overlapping questions"]
  O --> D
  D --> X["excel.ts, notesPdf.ts:<br/>Excel and PDF downloads"]
```

PDFs are processed one at a time. Each finished section is saved straight away, so a pause, provider error or restart never repeats finished work; after a restart the user resumes it, so the AI is not used without them knowing. Demo mode stores the text and waits for a provider.

The text of a PDF is untrusted: it is passed to the model as data, with no tools available. Page numbers outside the section are dropped. Terms are matched by name and abbreviation ("RAG" and "Retrieval-Augmented Generation (RAG)") within a PDF and on the "All terms" tab.

### Chat about a folder

```mermaid
flowchart LR
  Q["Question"] --> B{"Does the whole folder<br/>fit in the prompt?"}
  B -->|yes| M["All PDF text<br/>and notes"]
  B -->|no| K["AI names keywords,<br/>using the conversation"]
  K --> R["Rank passages (BM25),<br/>take the best that fit"]
  M --> A["AI answers and names<br/>its passages and basis"]
  R --> A
  A --> V["Drop unknown sources,<br/>label general knowledge"]
  V --> C[("notechats")]
```

The limit is 60,000 characters of material, or 16,000 for OpenAI-compatible services because of their free-tier limits. Search is by words rather than embeddings, so it works with every provider and needs no extra model or index; the keyword step covers synonyms and follow-ups such as "why is that?". An answer that names no real passage is never shown as coming from the PDFs. The last 12 messages are sent with each question.

### Quiz from a folder

`quiz.ts` merges duplicate terms across PDFs and picks the ones that are due, then new ones, then those asked longest ago. The AI writes the questions in batches, alternating multiple choice and short answer; the server shuffles the options. Solutions stay on the server until a question is answered. If grading fails, the question stays open, so an AI error never counts as a wrong answer.

Only missed terms are scheduled. They use the same boxes as [progress items](#progress-and-spaced-repetition), stored on the term itself, and a rewrite of the notes keeps them. Practice before the due date does not move the schedule. The last 20 quizzes of a folder are kept.

## Roles

A role decides which bank questions, rounds and level apply. `custom` is described by `CustomRole` (title, level, skills) in settings and copied into every session, loop and progress item, so changing it later does not alter old work. `roles.ts` adds the job and level to the interviewer, grader and question-writer prompts. For a custom role, technical, system design and project questions are always AI-written; other rounds borrow the Fresher or SDE II bank, depending on the level. The rubric skill `role-knowledge` covers job-specific knowledge that has no skill of its own.

## Code runner

`codeRunner.ts` writes the candidate's code and a test harness to a fresh temp folder, runs it, and parses the final `RESULT passed/total` line.

| Language | Harness | Command | Limits |
|---|---|---|---|
| Java | Hand-written `Main.java` per problem, using shared `check`/`run` helpers | `javac`, then `java -Xmx128m` | 30 s compile, 8 s run |
| Python | Generated from the problem's language-neutral test spec and appended to the code | `python3 -I` | 8 s |
| JavaScript | Generated from the same spec and appended to the code | `node --max-old-space-size=128` | 8 s |

A test spec is either a function with input/expected cases or a class with scripted method calls. Results are compared as canonical JSON, optionally ignoring order.

This is not a security sandbox. It is safe only because the one person running the app is also the one writing the code. Hosting the app publicly would need real isolation.

## Voice and delivery

```mermaid
flowchart LR
  Mic["Microphone"] --> R["recorder.ts:<br/>WAV, pace, pauses,<br/>pitch, volume"]
  Mic --> SR["Web Speech API:<br/>live transcript"]
  R -->|WAV + metrics| Up["POST /audio"]
  SR -->|answer text| Ans["POST /answer"]
  Up --> Disk[("data/audio/<br/>session/answer.wav")]
  Ans --> W["whisper.ts:<br/>verbatim transcript,<br/>filler words"]
  Disk --> W
  W --> G["Grader prefers the<br/>verbatim text"]
  R --> D["delivery.ts:<br/>rule-based delivery score"]
  D --> G
```

The browser measures timing and pitch itself, because Whisper's word timings were unreliable with the small model. Whisper is used only for the verbatim text and filler-word counts. Transcription starts in the background when an answer is submitted; grading waits for it.

## Data model and storage

`store.ts` keeps all collections in memory and rewrites `data/db.json` after every change: it writes a temp file, then renames it over the old one so a crash mid-write cannot corrupt the data. `DATA_DIR` moves the data folder, which the end-to-end test uses to avoid touching real data.

| Collection | Holds | Written by |
|---|---|---|
| `sessions` | Plan, turns (with audio metrics and Whisper results), hints, code/design work, feedback, style, retry link | `interview.ts`, code runs |
| `loops` | Multi-round interview loops and each round's status | Loop routes, `interview.ts` |
| `progress` | One item per weakness (role + skill): what went wrong, latest attempt, verified passes, spaced-repetition box and due date | `progress.ts` |
| `stories` | The candidate's story bank and where each story was used | Story routes, `interview.ts` |
| `resume` | One record, `main`: the profile and whether the user has confirmed it | `resume.ts` |
| `settings` | Model, demo mode, the user's own background notes, target JD and date, default style, company, language and fresh-question options | Settings route |
| `questions` | AI-generated questions with their source metadata | `generate.ts` |
| `notefolders`, `notes` | Notes folders, and one record per PDF with its status and terms | `notes.ts` |
| `notechats` | One conversation per notes folder, with sources | `notesChat.ts` |
| `quizzes` | Quizzes with questions, solutions and results | `quiz.ts` |
| `studyquestions` | Imported Study Hub questions (built-in ones stay in `server/content/study/`) | `study.ts` |
| `studyprogress` | Per question: confidence, bookmark, attempts, passes and due date | `study.ts` |
| `problems` | AI-generated coding problems with their test spec and validated languages | `generate.ts` |

Every other module goes through the store's `get`, `put`, `all` and `remove` functions. Moving to SQLite or Postgres would mean replacing `store.ts`, plus a one-time import of `db.json`.

## Progress and spaced repetition

Each graded round turns its top improvements into progress items, keeping one open item per role and skill. Items are scheduled in Leitner boxes:

```mermaid
flowchart LR
  N["New weakness<br/>box 0, due now"] --> R{"Review result"}
  R -->|independent pass| U["Up one box<br/>next review in 1 / 3 / 7 / 14 / 30 / 60 days"]
  R -->|passed with help| S["Same box<br/>due tomorrow"]
  R -->|missed, or the weakness showed up again| Z["Back to box 0<br/>due tomorrow"]
  U --> R
  S --> R
  Z --> R
```

With an interview date set, no interval is longer than half the days left, so every skill gets another look first. "Practice next" scores items by status, how overdue they are, the target role and the job description.

## Study Hub

Each file in `server/content/study/<technology>/` is one topic. Its header names the technology, the topic and the date it was checked. Each `#` heading is a question with a few fields and `##` sections. Folder and file names only set the order, so a new technology needs no code. A question with a missing field is logged and left out. The `check:` line lists statements that must appear in the question's sources, and `npm run check:study` verifies them online.

The browser loads the whole bank once and searches it locally. Opening a question stores nothing. Progress changes when the user rates an answer, sets a confidence level, or finishes an interview:

- A pass counts if it is the first one since a miss, or if a review is due. It moves the question up one box on the schedule above.
- Three counted passes give "mastered". It cannot be set by hand, and a miss removes it.
- Interviews change the schedule only when an AI graded them. Keyword grading is recorded but not trusted.

An interview on the Study Hub is a `PracticeSource` of kind `study`. Its questions are asked as written, so starting one needs no AI. They use the rubric skill `study-knowledge` with the question's own keywords.

## Request flow example: answering a question

```mermaid
sequenceDiagram
  participant U as Room page
  participant A as API
  participant E as interview.ts
  participant C as Claude CLI
  participant W as whisper.ts
  participant S as store

  U->>A: POST /sessions/:id/audio (WAV)
  A->>S: save data/audio/...wav
  U->>A: POST /sessions/:id/answer (text, metrics, audioId)
  A->>E: submitAnswer
  E->>W: transcribe in the background
  E->>C: context + transcript + rubric → follow up or move on?
  C-->>E: JSON reply with action (followup or next), text and probe
  E->>S: save turns
  A-->>U: updated session
  W-->>S: Whisper result saved when ready
```

## Frontend

The UI is a small React app with hash routing in `web/main.tsx`. Its routes are `#/`, `#/session/:id`, `#/review/:id`, `#/progress`, `#/progress/trends`, `#/study`, `#/study/:id`, `#/notes`, `#/notes/:id`, `#/notes/:id/ask`, `#/notes/:id/quiz`, `#/practice/resume`, `#/practice/notes/:id`, `#/profile`, `#/profile/stories` (also `#/stories`) and `#/settings`. A context provider holds the AI status, Whisper status and settings. All server calls go through `web/api.ts`, which reuses the types from `shared/types.ts`, so the API contract is checked at compile time on both sides.

Trend charts are hand-written SVG in `web/components/Trends.tsx`, with no chart library. Colours come from CSS variables in `web/styles.css` with separate light and dark values.

## Testing

`npm run e2e` builds nothing itself; run `npm run build` first. It starts the real server against a temporary data folder in demo mode and exercises every route: every role and round, both modes, all three code runners, loops, partial rounds, recordings, profiles, JD suggestions, spaced repetition, trends, model answers, retries and the Study Hub. With `E2E_AI=1` it also runs a real Claude drill and a web-searched fresh question; with `E2E_AI_CODING=1` it generates and validates a coding problem. Those two options use your Claude plan.

`npm run typecheck` checks the server, the UI and the shared types together.

## Known limits

- **Single user, no login.** Settings and data are global, and the server trusts every request.
- **Whole-file writes.** Every change rewrites `db.json`, which slows down as the data grows, and two server processes on one file would overwrite each other.
- **Code runs unsandboxed** with the local toolchains, protected only by timeouts and memory caps.
- **Built for one machine.** API-key providers remove the dependency on a local Claude login, but hosting would still need a hosted database, a code sandbox, hosted speech-to-text, blob storage for audio, and authentication.
- **AI grading varies a little between runs.** Re-grading the same session can move a score by a point.
