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

### Fresh questions (web search, company, JD)

Tick **Fresh questions** when starting a session and Claude first searches the web for questions candidates report being asked recently (Glassdoor, Blind, LeetCode Discuss, Reddit and similar) for your role, round and **target company**, then writes new questions in the bank's own format. If you saved a job description, they are tailored to it. Each generated question shows where it came from, with source links. Generated questions are saved to your bank (**Settings → Fresh questions**, where you can also generate more in advance or remove them) and are reused in later sessions.

- Coding problems are only kept if Claude's own reference solution passes its tests, in each language offered.
- When a retest runs out of unused questions for a skill, a new one is generated automatically.
- Turn web search off in Settings to generate faster from the JD or the model's knowledge alone.
- Customer-simulation rounds still use the built-in briefs.

**Build a loop from this JD** (under *Target interview*) plans the rounds the company most likely runs, the skills to focus on and an interview style.

### Interview styles

Pick **Balanced**, **Big Tech**, **Startup**, **Enterprise / fintech** or **Customer-facing**. A style changes which questions are picked, how the interviewer probes and how strictly the round is graded. A target company name steers question search and the interviewer's tone; the app never claims to be that company.

### Coding in Java, Python or JavaScript

Coding rounds offer Java (needs a JDK), Python (needs `python3`) and JavaScript (runs on the app's Node). Switch language inside the round; your code is kept per language. Set the default under **Settings → Coding**.

### Spaced repetition and trends

Every weakness on **My Progress** has a review schedule. Each independent pass moves it up a box and pushes the next review further out (1, 3, 7, 14, 30, 60 days); a miss brings it back the next day. With an interview date set, gaps shrink so everything gets another look first. **Practice next** picks the most overdue item.

**My Progress → Trends** charts your scores per session, pace, filler words and thinking time, and how often each rubric skill was met earlier versus recently.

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
E2E_AI=1 npm run e2e                  # plus a Claude drill and a web-searched fresh question (uses your plan)
E2E_AI=1 E2E_AI_CODING=1 npm run e2e  # also generates and validates one coding problem
```

## Layout

See [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) for how the pieces fit together, with diagrams.


- `server/content/`: question bank, skills and rubric, coding problems with Java test harnesses, customer briefs, starter stories
- `server/engine/`: question selection, demo interviewer, Claude CLI provider, session lifecycle, progress and Practice next
- `server/content/profiles.ts`: interview styles
- `server/engine/generate.ts`: web-searched / JD-tailored question generation, coding-problem validation, loop-from-JD
- `server/engine/trends.ts`: per-session scores, delivery metrics and skill hit rates over time
- `server/codeRunner.ts`: runs Java, Python and JavaScript solutions against the tests (local toolchains, timeouts)
- `web/`: React UI (Practice, Interview room, Review, My Progress, Story bank, Settings)
