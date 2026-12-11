# Interview Prep

A personal, voice-first mock interview simulator for Senior Java Backend, SDE II and Forward Deployed Engineer roles. It runs locally as a single-user web app.

## Setup

Requirements: Node 20+, a JDK (for running code in coding rounds), and Chrome or Edge (for voice input).

```bash
npm install
npm run build
npm start            # http://localhost:5174
```

To work on the app with hot reload, run `npm run dev` instead.

### AI interviewer (no API key needed)

The app calls the **Claude Code CLI** (`claude -p`), which uses your existing Claude login. Each interviewer turn counts toward your plan's usage limits. The app finds the CLI automatically:

1. `CLAUDE_BIN`, if set
2. `claude` on your PATH
3. the binary bundled with the Claude Code VS Code / Cursor extension

If no CLI is found, or **Settings → Force demo mode** is on, the app runs in **demo mode**: seeded questions, rule-based follow-ups and keyword-rubric grading. A banner shows when demo mode is active. If a single AI call fails, that turn falls back to demo logic.

Use **Settings → Test connection** to check the CLI. Sonnet is the default model; Haiku is faster.

### Voice and delivery feedback (free, offline)

When you speak an answer, the app records it in the browser and measures pace, thinking time, long pauses, pitch variation and whether your volume trails off. The feedback page shows a "How you sounded" section with a replay of each answer.

For accurate technical terms and filler-word counts, install local Whisper once:

```bash
./scripts/setup-whisper.sh   # builds whisper.cpp into ./tools and downloads base.en (~150 MB)
```

Whisper is used only for the verbatim text and filler words. Timing comes from the browser's own measurements, because Whisper's word timestamps were unreliable on this model. Recordings are stored in `data/audio/`.

### Data

Everything is saved in `data/db.json`: sessions, loops, progress, stories and settings. Use **Settings → Export JSON** to back it up. The app listens only on 127.0.0.1.

## Verification

```bash
npm run build && npm run e2e          # API end-to-end checks, demo interviewer
E2E_AI=1 npm run e2e                  # plus one drill through Claude (uses your plan)
```

## Layout

- `server/content/`: question bank, skills and rubric, coding problems with Java test harnesses, customer briefs, starter stories
- `server/engine/`: question selection, demo interviewer, Claude CLI provider, session lifecycle, progress and Practice next
- `server/javaRunner.ts`: compiles and runs `Solution.java` against the harness (local JDK, timeouts)
- `web/`: React UI (Practice, Interview room, Review, My Progress, Story bank, Settings)
