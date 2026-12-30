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

![The system in four layers: the browser, the server, your machine and, only if you turn it on, the internet](system.svg)

1. The page talks to the JSON API and does not call an AI or a tool directly. The one exception is the optional natural voice, which the page plays straight from Google.
2. The engine holds all the logic and makes every AI call.
3. The AI runs through the local Claude Code CLI by default.
4. All data is one JSON file, plus the recordings.

Nothing leaves the machine unless you turn on web search for fresh questions, choose an API provider or turn on the natural voice. The server listens only on `127.0.0.1` and has no login, because it is built for one person on their own computer.

**How to read the diagrams below.** Colours say who does each step: purple is the AI, blue is Mockio's own code, green is you, and amber is saved data. Red marks a dead end. Numbers give the order when there is one path.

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
| `server/engine/study.ts` | Study Hub: confidence and review dates, the starter pack switch, questions the user writes, JSON imports with duplicate checks, and interviews on its questions. Never calls an AI. |
| `server/engine/sheets.ts` | Spreadsheet import: opens Excel, CSV and Google Sheets, guesses each tab's kind and columns, previews and saves rows, and matches re-imports to earlier ones. Never calls an AI. |
| `server/xlsx.ts` | A small reader for .xlsx files that keeps formulas, merged cells and dropdown values. |
| `server/engine/stories.ts` | Story bank drafts from the resume. |
| `server/engine/roles.ts` | Custom role cleaning, which bank questions fit a role, and the job and level instructions for prompts. |
| `server/notesPdf.ts` | Notes and chat as PDF downloads. |
| `server/engine/studyExtras.ts` | Study Hub diagrams and AI-written flip cards, kept once made, and the review schedule of flip cards. |
| `server/engine/teach.ts` | "Teach it": the user explains a Study Hub question to an AI learner. Key points, mistakes, hints and the result. |
| `shared/studyCards.ts` | Flip cards from a question, the order of a round, and the Anki export. Shared so both sides agree on card ids. |
| `shared/studySearch.ts` | Study Hub search and filters, run in the browser. |
| `shared/markdown.ts` | Parses the Markdown subset used in chat answers, for the page and the PDF. |
| `server/excel.ts` | Builds the folder workbook and merges duplicate terms. |
| `server/codeRunner.ts` | Runs Java, Python and JavaScript solutions against a problem's tests. |
| `server/whisper.ts` | Finds the local whisper.cpp build and transcribes recordings. |
| `server/voice.ts` | The natural voice: finds the Gemini key (settings, environment or Mac Keychain) and gets a single-use token for the page. |
| `shared/voice.ts` | The choice of natural voices, what is read aloud, and the check that the voice keeps to its line. |
| `server/content/` | Seeded data: `questions.ts` and `questionsByRole.ts` (bank and customer briefs), `skills.ts` (rubric taxonomy), `coding.ts` and `codingByRole.ts` (problems and tests), `profiles.ts` (interview styles), `stories.ts` (starter stories), `study/` (Study Hub questions as Markdown) and `studyFiles.ts` (reads them). |
| `web/` | React UI built with Vite. `pages/` has one file per screen; `components/` has the code editor, design pad and trend charts; `api.ts` is the typed API client; `speech.ts` and `liveVoice.ts` handle speech; `appState.ts` holds the shared state, apart from `main.tsx` so that a hot update cannot start the app twice. |
| `scripts/e2e-api.ts` | End-to-end API test that starts the real server against a throwaway data folder. |
| `scripts/e2e-sheets.ts` | Its spreadsheet import checks: builds workbooks in memory and stands in for Google Sheets. |
| `scripts/check-study-sources.ts` | Checks that every Study Hub source opens and contains the statements it is cited for. |
| `scripts/setup-whisper.sh` | One-time build of whisper.cpp and model download into `tools/`. |

Git ignores `data/`, `dist/`, `tools/` and `node_modules/`.

## The interview engine

### Session lifecycle

A `Session` moves through four phases. In `closing`, the candidate may ask the interviewer up to two questions: the first gets a reply, the second leads to the wrap-up. Every candidate turn goes through `submitAnswer`, which decides what happens next based on the phase and mode.

```mermaid
stateDiagram-v2
  [*] --> question: startSession
  question --> question: answer, follow-up or coach note, next question
  question --> closing: last question done
  closing --> wrapup: your 2nd question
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
- **Coaching:** after each answer the coach writes a short note. A hint ladder goes nudge → pattern or focus area → strategy or structure → full explanation. The explanation is held back until the candidate has retried. All help is recorded and shown in the feedback. **Pause** stops the clock and is saved with the session (`pausedAt`, `pausedMs`), so it survives a reload; answers and hints wait until Resume, and paused time is left out of the feedback. Mock rounds cannot be paused.

**Wording.** Lines said to the candidate get the `SPOKEN` instruction (contractions, short sentences, a brief neutral reaction, no verdict); grading does not. When the AI moves on, it may return a short bridge that goes before the next question. Without one, a set phrase from `MOVE_ON` is used.

### Grading

`endSession` waits up to five minutes for any pending Whisper jobs, then grades:

```mermaid
sequenceDiagram
  autonumber
  participant UI as Browser
  participant E as interview.ts
  participant AI as AI provider
  participant S as progress.ts, store
  UI->>E: End the round
  E->>E: Wait for Whisper (up to 5 min)
  E->>AI: Transcript, rubric, outlines, work, delivery
  AI-->>E: Scores, evidence, improvements, model answers
  E->>E: Check against the rubric, fill gaps
  E->>S: Update progress, schedule the next review
  E->>S: Save the session
  E-->>UI: Session with feedback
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
  classDef ai fill:#ece9ff,stroke:#5b4bdb,color:#1b1a2e
  classDef code fill:#e5ebfb,stroke:#3651a8,color:#1b1a2e
  classDef you fill:#e3f4ea,stroke:#1f7a4d,color:#1b1a2e
  classDef data fill:#fdf0d6,stroke:#8f5d00,color:#1b1a2e
  classDef bad fill:#fbe4e0,stroke:#b3362a,color:#1b1a2e
  A["Request: role, round, count,<br/>company, JD, style, target skill"]:::you --> B{"Web search on?"}:::code
  B -->|yes| W["AI searches recent interview reports<br/>(at most 4 searches, 2 page reads)"]:::ai
  B -->|no| N["AI uses the JD<br/>or its own knowledge"]:::ai
  W --> E["AI writes questions in the bank's format:<br/>prompt, rubric, outline, sources"]:::ai
  N --> E
  E --> F{"Coding round?"}:::code
  F -->|no| G["Keep only the skills<br/>allowed for the round"]:::code
  F -->|yes| H["Run the AI's solution against its own<br/>tests in Java, Python and JavaScript"]:::code
  H --> I{"Passed in any language?"}:::code
  I -->|no| X["Reject the problem"]:::bad
  I -->|yes| J["Keep only the languages<br/>that passed"]:::code
  G --> K[("questions collection")]:::data
  J --> K
```

Generated questions use the same `Question` shape as the seeded bank, so rubric grading, progress tracking and retests work on them unchanged. Removing one in Settings only marks it `retired`, so old sessions that used it still render.

## Resume and profile

```mermaid
flowchart TD
  classDef ai fill:#ece9ff,stroke:#5b4bdb,color:#1b1a2e
  classDef code fill:#e5ebfb,stroke:#3651a8,color:#1b1a2e
  classDef you fill:#e3f4ea,stroke:#1f7a4d,color:#1b1a2e
  classDef data fill:#fdf0d6,stroke:#8f5d00,color:#1b1a2e
  classDef bad fill:#fbe4e0,stroke:#b3362a,color:#1b1a2e
  A["① Resume PDF"]:::you --> B["② pdf.ts reads the text<br/>and removes contact details"]:::code
  B --> C["③ You check and edit the text"]:::you
  C --> D["④ AI sorts it into jobs,<br/>projects and skills"]:::ai
  D --> E["⑤ Values not found in the<br/>text are marked"]:::code
  E --> F[("resume: draft")]:::data
  F --> G["⑥ You correct and save"]:::you
  G --> H[("resume: confirmed")]:::data
  H --> I["⑦ candidateBackground() goes into<br/>interview, grading and question prompts"]:::code
```

The PDF is never written to disk, and nothing is saved or sent until the user has seen the text. Contact details are removed with patterns, both after reading and again before sending. Addresses vary too much to catch every one, which is why the user checks the text.

The AI is told to copy, not improve. `matcher` then marks a value if it has a number that is not in the resume, or too many unknown words. A draft is never used in interviews. `candidateBackground` joins the confirmed resume with the user's own notes and stays under about 6,000 characters, because it is sent with every interview turn.

### Story drafts

`stories.ts` asks for one story per resume entry that has none (`resumeEntryId`). A fact with a number that is not in that entry is dropped, and each missing part is stored as `(Fill in: question)`, which the UI shows as a question and the interviewer sees as "not written down yet". Starter examples nobody edited are removed.

## Interviews on the resume or notes

A session can have a `source`: the resume, or a notes folder. `sources.ts` gives the question writer the material, and the questions are marked with that source so they never appear in normal interviews. The source decides the round (`project` or `technical`), so grading works unchanged. If the AI fails, plain questions come from the notes' own questions or the resume entries, and the session says so. Progress items keep the source, so a retest asks something new from the same material; when a folder is deleted, its `notes-knowledge` items are no longer offered.

## PDF notes

```mermaid
flowchart TD
  classDef ai fill:#ece9ff,stroke:#5b4bdb,color:#1b1a2e
  classDef code fill:#e5ebfb,stroke:#3651a8,color:#1b1a2e
  classDef you fill:#e3f4ea,stroke:#1f7a4d,color:#1b1a2e
  classDef data fill:#fdf0d6,stroke:#8f5d00,color:#1b1a2e
  classDef bad fill:#fbe4e0,stroke:#b3362a,color:#1b1a2e
  U["① Upload a PDF"]:::you --> F[("data/notes/ID/source.pdf")]:::data
  F --> R["② pdf.ts: text per page,<br/>OCR for scanned pages"]:::code
  R --> P[("pages.json")]:::data
  P --> S["③ Split into sections<br/>of about 12,000 characters"]:::code
  S --> A["④ AI writes the terms"]:::ai
  A --> Q{"Full sentences,<br/>long enough?"}:::code
  Q -->|no: one rewrite| A
  Q -->|yes, or still weak and marked| D[("notes collection")]:::data
  D --> O["⑤ After the last section, AI<br/>replaces overlapping questions"]:::ai
  O --> D
  D --> X["⑥ Excel and PDF downloads"]:::code
```

PDFs are processed one at a time. Each finished section is saved straight away, so a pause, provider error or restart never repeats finished work; after a restart the user resumes it, so the AI is not used without them knowing. Demo mode stores the text and waits for a provider.

The text of a PDF is untrusted: it is passed to the model as data, with no tools available. Page numbers outside the section are dropped. Terms are matched by name and abbreviation ("RAG" and "Retrieval-Augmented Generation (RAG)") within a PDF and on the "All terms" tab.

### Chat about a folder

```mermaid
flowchart TD
  classDef ai fill:#ece9ff,stroke:#5b4bdb,color:#1b1a2e
  classDef code fill:#e5ebfb,stroke:#3651a8,color:#1b1a2e
  classDef you fill:#e3f4ea,stroke:#1f7a4d,color:#1b1a2e
  classDef data fill:#fdf0d6,stroke:#8f5d00,color:#1b1a2e
  classDef bad fill:#fbe4e0,stroke:#b3362a,color:#1b1a2e
  Q["① Your question"]:::you --> B{"Does the whole folder<br/>fit in the prompt?"}:::code
  B -->|yes| M["All PDF text and notes"]:::code
  B -->|no| K["② AI names keywords,<br/>using the conversation"]:::ai
  K --> R["③ Rank passages (BM25),<br/>take the best that fit"]:::code
  M --> A["④ AI answers and names<br/>its passages"]:::ai
  R --> A
  A --> V["⑤ Drop unknown sources,<br/>label general knowledge"]:::code
  V --> C[("notechats")]:::data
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

**Reading aloud.** `speak` in `web/speech.ts` uses the browser's voice, or Gemini Live when it is turned on in Settings. For Live, `server/voice.ts` trades the Gemini key for a single-use token (`POST /api/voice/pass`), and `web/liveVoice.ts` opens a WebSocket from the page to Google and plays the sound. Only the line's text is sent, inside `<line>` tags so that the model reads it and does not answer it. `offScript` in `shared/voice.ts` compares what was said with the line. If they differ, or anything fails, the browser's voice reads the line, and Live is tried again after a minute.

```mermaid
flowchart TD
  classDef ai fill:#ece9ff,stroke:#5b4bdb,color:#1b1a2e
  classDef code fill:#e5ebfb,stroke:#3651a8,color:#1b1a2e
  classDef you fill:#e3f4ea,stroke:#1f7a4d,color:#1b1a2e
  classDef data fill:#fdf0d6,stroke:#8f5d00,color:#1b1a2e
  classDef bad fill:#fbe4e0,stroke:#b3362a,color:#1b1a2e
  Mic["Microphone"]:::you
  Mic --> R["recorder.ts, in the browser:<br/>WAV, pace, pauses, pitch, volume"]:::code
  Mic --> SR["Web Speech API, in the browser:<br/>live transcript"]:::code
  R -->|WAV| Disk[("data/audio/session/answer.wav")]:::data
  SR -->|answer text| W["whisper.ts: verbatim<br/>transcript, filler words"]:::code
  Disk --> W
  R -->|metrics| D["delivery.ts:<br/>rule-based delivery score"]:::code
  W --> G["AI grader, using the<br/>verbatim text first"]:::ai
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
| `studyextras` | Per question: the AI's diagram and flip cards. Never changes the question itself | `studyExtras.ts` |
| `studycards` | Per flip card: box, due date, reviews and lapses | `studyExtras.ts` |
| `teachings` | Per teaching session: key points, mistakes, conversation and result | `teach.ts` |
| `problems` | AI-generated coding problems with their test spec and validated languages | `generate.ts` |

Every other module goes through the store's `get`, `put`, `all` and `remove` functions. Moving to SQLite or Postgres would mean replacing `store.ts`, plus a one-time import of `db.json`.

## Progress and spaced repetition

Each graded round turns its top improvements into progress items, keeping one open item per role and skill. Items are scheduled in Leitner boxes:

```mermaid
flowchart TD
  classDef ai fill:#ece9ff,stroke:#5b4bdb,color:#1b1a2e
  classDef code fill:#e5ebfb,stroke:#3651a8,color:#1b1a2e
  classDef you fill:#e3f4ea,stroke:#1f7a4d,color:#1b1a2e
  classDef data fill:#fdf0d6,stroke:#8f5d00,color:#1b1a2e
  classDef bad fill:#fbe4e0,stroke:#b3362a,color:#1b1a2e
  N["New weakness<br/>box 0, due now"]:::data --> R{"Result of each review"}:::code
  R -->|passed alone| U["Up one box: next review in<br/>1, 3, 7, 14, 30 or 60 days"]:::you
  R -->|passed with help| S["Same box<br/>due tomorrow"]:::data
  R -->|missed, or it showed up again| Z["Back to box 0<br/>due tomorrow"]:::bad
```

With an interview date set, no interval is longer than half the days left, so every skill gets another look first. "Practice next" scores items by status, how overdue they are, the target role and the job description.

## Study Hub

The Study Hub holds the user's own material (imported from spreadsheets, written by hand, or saved from interview reviews) and a built-in starter pack. `technology` is shown as "Subject". The setting `studyStarterPack` hides the built-in questions from the hub, search, imports and duplicate checks without touching their progress.

### Spreadsheet import

```mermaid
flowchart TD
  classDef ai fill:#ece9ff,stroke:#5b4bdb,color:#1b1a2e
  classDef code fill:#e5ebfb,stroke:#3651a8,color:#1b1a2e
  classDef you fill:#e3f4ea,stroke:#1f7a4d,color:#1b1a2e
  classDef data fill:#fdf0d6,stroke:#8f5d00,color:#1b1a2e
  classDef bad fill:#fbe4e0,stroke:#b3362a,color:#1b1a2e
  F["① A file (.xlsx, .csv)<br/>or a Google Sheets link"]:::you --> R["② read: open it and<br/>analyse each tab"]:::code
  R --> P["③ A SheetPlan per tab:<br/>Mockio's guess, which you can correct"]:::code
  P --> V["④ preview: each row marked<br/>new, changed or duplicate"]:::code
  V --> S["⑤ You save the rows you chose"]:::you
  S --> D[("studyquestions")]:::data
```

`readSheets` opens the workbook and keeps it in memory for an hour under a `bookId`, so preview and save do not send the file again. A Google Sheets link is turned into Google's own `export?format=xlsx` address (no other address is fetched), because the Excel download keeps the formulas and dropdowns that CSV loses. `MOCKIO_GOOGLE_DOCS_URL` points it elsewhere for tests.

`analyse` makes a `SheetPlan` for each tab without AI:

1. The header row is the row of short labels with data under it that matches the most known column names, within the first 25 rows. Without one, columns are named by letter.
2. Columns are matched by name first (`NAMES` in `sheets.ts`), then by content: web links, status words, priorities like P0, difficulty words, cells that ask questions, and long text for the answer. A column whose formulas compare the user's choice with a letter is the answer key of a quiz.
3. The kind follows from the columns: two or more option columns make a quiz, a question column whose cells ask questions makes `qa`, and short terms with notes make `cards`.

`candidates` turns rows into loose question fields for `cleanStudyQuestion`. Topic and subject columns are filled down, and a row holding only a short label becomes the topic of the rows under it. For cells that are empty but have a formula like `IF(F4="A","…","…")`, the compared value or the text it shows is used. Short lines that head parts of a cell become bold.

Each imported question stores `from` (source, tab and row). The source is `google:<id>` or `file:<name>`. A re-import matches a row to an earlier import of the same source and tab by question text, or by row when the question was reworded (50% shared words). The result is `same`, `update` or, if the user edited it in Mockio, `kept`. Other rows are checked against the whole hub for exact and close duplicates. Saving updates in place, which keeps the id and the progress. A sheet's status sets confidence only for questions with no progress yet (`seedConfidence`).

### Built-in questions

Each file in `server/content/study/<technology>/` is one topic. Its header names the technology, the topic and the date it was checked. Each `#` heading is a question with a few fields and `##` sections. Folder and file names only set the order, so a new technology needs no code. A question with a missing field is logged and left out. The `check:` line lists statements that must appear in the question's sources, and `npm run check:study` verifies them online.

The browser loads the whole bank once and searches it locally. Opening a question stores nothing. Progress changes when the user rates an answer, sets a confidence level, or finishes an interview:

- A pass counts if it is the first one since a miss, or if a review is due. It moves the question up one box on the schedule above.
- Three counted passes give "mastered". It cannot be set by hand, and a miss removes it.
- Interviews change the schedule only when an AI graded them. Keyword grading is recorded but not trusted.

### Diagrams and flip cards

These are for people who learn by seeing. Both live in `studyextras`, beside the question, so built-in questions get them too and a re-import never touches them.

- **Pictures.** `drawDiagram` asks the AI for an SVG picture of the thing itself (not a flowchart), with a fixed palette, three numbered markers and three matching notes, only when the user clicks **Draw a picture** (or **Draw pictures** for a list), and keeps it (`format: 'svg'`). `checkSvg` allows only drawing elements (no `style`, `script`, `foreignObject`, `image` or links), checks that tags nest, escapes a bare `&` or `<`, and refuses outside URLs and event attributes; a refused picture is asked for once more. The browser shows it as an `<img>` with a data URL, so it can run no script and load nothing; if the image fails, it asks once for a new one. Calls for the same question are shared, and at most three run at once. `drawAhead` keeps an in-memory queue of questions to draw in the background, at most two at a time, so the question on screen always has a free slot; the **Draw pictures** button queues the whole list. `GET /api/study/pictures?since=` reports progress and the pictures finished since then. Early Mermaid diagrams (no `format`) are not shown; the button draws a picture in their place. A question's own `diagram` (from a sheet's Diagram column or the editor) is shown instead: Mermaid (loaded on first use with `securityLevel: 'strict'`), an image link, or text drawn with characters.
- **Flip cards.** `cardsFor` (shared) makes cards from a question: `<id>~q` for the question and `<id>~f<n>` for each follow-up. When the AI has written cards (`writeCards`, six questions per call, only from questions with an answer), they replace those as `<id>~a<n>`. Writing new ones deletes the reviews of the old ones. `rateCard` maps Anki's buttons onto the shared schedule: Again sends a card back ten minutes later, Hard waits half the current interval, Good moves one box and Easy two. Card reviews do not change the question's own confidence, which comes from recall, ratings and interviews.

### Teach it

`startTeaching` asks the AI once for 3 to 5 key points from the saved answer (the first is the main idea) and one per follow-up, up to three. Missing answers and follow-ups are written by the AI and labelled. Each reply is one more call: the AI says which open points were explained, whether something was wrong, and what the learner says next. The rules live in `teach.ts`, not in the prompt: a mistake is explained after two failed tries, a point that needed a hint or an explanation counts as `helped`, and when nothing is open the learner asks for a 60-second answer. The result is `right` if every point was explained without help and every mistake was corrected by the user, `wrong` if the main idea is missing, and `partly` otherwise. It is recorded as an attempt with `via: 'teach'`. Stopping early records nothing.

`view` removes the names of open points, the reference and the mistakes until the session is over. A turn is saved only after the AI has replied, so a failed request loses nothing. Teachings are not `sessions`, so they stay out of trends and interview scores. Recordings are only made for local Whisper, and are deleted after transcription.

An interview on the Study Hub is a `PracticeSource` of kind `study`. Its questions are asked as written, so starting one needs no AI. They use the rubric skill `study-knowledge` with the question's own keywords.

## Request flow example: answering a question

```mermaid
sequenceDiagram
  autonumber
  participant U as Room page
  participant E as interview.ts
  participant W as whisper.ts
  participant AI as AI provider
  participant S as store
  U->>S: POST /audio: the recording
  U->>E: POST /answer: text, metrics, audio id
  E-)W: Transcribe in the background
  E->>AI: Follow up or move on?
  AI-->>E: Follow-up or next, with what to say
  E->>S: Save the turns
  E-->>U: Updated session
  W-)S: Whisper result, when ready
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
