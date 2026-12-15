# Mockio guide

Everything the [README](../README.md) leaves out.

- [AI provider](#ai-provider)
- [Fresh questions (web search, company, JD)](#fresh-questions-web-search-company-jd)
- [Interview styles](#interview-styles)
- [Coding in Java, Python or JavaScript](#coding-in-java-python-or-javascript)
- [Study Hub](#study-hub)
- [Spaced repetition and trends](#spaced-repetition-and-trends)
- [My profile: interviews based on your resume](#my-profile-interviews-based-on-your-resume)
- [Roles](#roles)
- [Notes from your PDFs, with chat, quiz, Excel and PDF downloads](#notes-from-your-pdfs-with-chat-quiz-excel-and-pdf-downloads)
- [Voice and delivery feedback (free, offline)](#voice-and-delivery-feedback-free-offline)
- [Data](#data)
- [Changing the code](#changing-the-code)
- [Running the tests](#running-the-tests)
- [Where the code is](#where-the-code-is)

## AI provider

Choose one under **Settings → AI provider**:

| Provider | Cost | Web search for fresh questions |
|---|---|---|
| **Claude Code CLI** (default) | Your paid Claude plan (Pro or Max); uses your existing login, no key | Yes |
| **Google Gemini API** | Free tier with rate limits; key from Google AI Studio | Yes (Google Search) |
| **OpenAI-compatible**: Groq, Cerebras, OpenRouter, GitHub Models, Mistral, Hugging Face, NVIDIA, Ollama, LM Studio | Free tiers with rate limits, free credits, or free and local | No |
| **Anthropic API key** | Pay per use, no subscription | Yes |

### Getting a free key and saving it

The app has no built-in keys: each key belongs to your own account and its free quota, and keys must never be committed to the repo.

**Google Gemini (free tier, with web search)**

1. Go to [Google AI Studio → API keys](https://aistudio.google.com/apikey) and sign in with a Google account.
2. Click **Create API key** and copy it.
3. In the app, open **Settings → AI provider**, choose **Google Gemini API** and paste the key into **API key**.
4. Click **Load available models** and pick one (for example a "flash" model; they are fast and in the free tier).
5. Click **Save**, then **Test connection**.

**Groq (free tier, very fast, no web search)**

1. Go to the [Groq console → API keys](https://console.groq.com/keys), sign up and click **Create API key**. Copy it.
2. In **Settings → AI provider**, choose **OpenAI-compatible** and click the **Groq** preset (this fills in the base URL).
3. Paste the key, click **Load available models**, pick a model, then **Save** and **Test connection**.

**Other free services** work the same way as Groq: choose **OpenAI-compatible**, click the service, paste its key, then **Load available models**, **Save** and **Test connection**. Each service keeps its own saved key, so you can switch between them without pasting again.

| Service | What's free | Get a key | Notes |
|---|---|---|---|
| Groq | Free tier, no card; daily caps | [console.groq.com/keys](https://console.groq.com/keys) | Very fast |
| Cerebras | Free tier; per-minute and daily caps | [cloud.cerebras.ai](https://cloud.cerebras.ai) | Very fast |
| OpenRouter | Free models (`:free` in the name), about 50 requests a day | [openrouter.ai/keys](https://openrouter.ai/keys) | Many models behind one key |
| GitHub Models | Free with a GitHub account; per-model limits | [Fine-grained token](https://github.com/settings/personal-access-tokens/new) with **Models: read** | Model ids look like `openai/gpt-4.1-mini` |
| Mistral | Free "Experiment" plan, no card (phone verification) | [console.mistral.ai](https://console.mistral.ai/api-keys) | Mistral says these requests may be used for training |
| Hugging Face | Small free monthly credit | [Access token](https://huggingface.co/settings/tokens) with **Make calls to Inference Providers** | Many open models |
| NVIDIA | Free credits on sign-up, which run out | [build.nvidia.com](https://build.nvidia.com) | |
| Ollama / LM Studio | Free and private, on your computer; no key | [ollama.com](https://ollama.com/download), [lmstudio.ai](https://lmstudio.ai) | Slow without a GPU |

Free tiers and their limits change often; each service's console shows the current numbers. For grading quality, prefer the larger models a service offers.

**Anthropic API (paid per use):** create a key in the [Anthropic Console](https://console.anthropic.com/settings/keys), choose **Anthropic API key**, paste it, pick a model, **Save** and **Test connection**.

**Alternative: environment variables.** Instead of saving the key in the app, set it in your shell before starting the server, and the app picks it up:

```bash
export GEMINI_API_KEY="your-key"           # Gemini (GOOGLE_API_KEY also works)
export OPENAI_COMPAT_API_KEY="your-key"    # any OpenAI-compatible service
export ANTHROPIC_API_KEY="your-key"        # Anthropic API
npm start
```

You still choose the provider and model in Settings; the key field then shows "from environment". A key saved in the app takes priority over the environment variable.

To change or remove a key, type a new one over it, or click **Remove key**.

Keys are stored only in `data/db.json` on your machine (git-ignored), are never sent back to the browser, and are left out of exports. You can also set `ANTHROPIC_API_KEY`, `GEMINI_API_KEY` or `OPENAI_COMPAT_API_KEY` in the environment instead. On Gemini's free tier, Google may use prompts to improve its products, so your answers and background notes would be sent there.

If no provider is configured, or **Force demo mode** is on, the app runs in **demo mode**: seeded questions, rule-based follow-ups and keyword-rubric grading. If a single AI call fails (for example a free-tier rate limit), that turn falls back to demo logic, so an interview never stops. **Test connection** checks the chosen provider.

## Fresh questions (web search, company, JD)

Tick **Fresh questions** when starting a session and Claude first searches the web for questions candidates report being asked recently (Glassdoor, Blind, LeetCode Discuss, Reddit and similar) for your role, round and **target company**, then writes new questions in the bank's own format. If you saved a job description, they are tailored to it. Each generated question shows where it came from, with source links. Generated questions are saved to your bank (**Settings → Fresh questions**, where you can also generate more in advance or remove them) and are reused in later sessions.

- Coding problems are only kept if Claude's own reference solution passes its tests, in each language offered.
- When a retest runs out of unused questions for a skill, a new one is generated automatically.
- Turn web search off in Settings to generate faster from the JD or the model's knowledge alone.
- Customer-simulation rounds still use the built-in briefs.

**Build a loop from this JD** (under *Target interview*) plans the rounds the company most likely runs, the skills to focus on and an interview style.

## Interview styles

Pick **Balanced**, **Big Tech**, **Startup**, **Enterprise / fintech** or **Customer-facing**. A style changes which questions are picked, how the interviewer probes and how strictly the round is graded. A target company name steers question search and the interviewer's tone; the app never claims to be that company.

## Coding in Java, Python or JavaScript

Coding rounds offer Java (needs a JDK), Python (needs `python3`) and JavaScript (runs on the app's Node). Switch language inside the round; your code is kept per language. Set the default under **Settings → Coding**.

## Study Hub

**Study Hub** holds interview questions on Core Java, Spring and Spring Boot, databases and SQL, and microservices with Kafka, aimed at engineers with about five to seven years of experience. It needs no AI and no internet.

- **Quick** shows the idea in plain words and the full interview answer, with details and follow-ups you can open. **In depth** opens everything. **Test myself** hides the answer until you have tried, and then asks how you did.
- Reading a question does not count as progress. Rate yourself after **Test myself**, or set your confidence under the answer. **Mastered** is earned by passing three reviews, each on or after its due date.
- **Mock interview** asks questions from your current list, starting with those that need revision. With an AI provider, the result also updates your review dates.
- Keys: `/` search, `j` and `k` next and previous, `b` bookmark, space to show the answer, and `1` `2` `3` to rate it.

The answers were written by AI. Their main facts were checked against the linked sources, but no human expert has reviewed them. After you have checked one, press **I checked this answer**.

### Importing questions

**Import** accepts CSV or JSON, and shows what it found before anything is saved. Every question needs `technology`, `topic`, `question` and `answer`. A new technology or topic appears by itself. These are optional:

| Column | Value |
|---|---|
| `subtopic`, `simple`, `internals`, `example`, `code`, `alternatives` | Text |
| `pros`, `cons`, `mistakes` | Several values separated by `\|` or line breaks |
| `followUps` | `question :: answer`, separated by `\|` or line breaks. In JSON, a list of `{"question", "answer"}` |
| `difficulty` | `easy`, `medium` or `hard` |
| `levels` | `junior`, `mid`, `senior`, separated by commas |
| `type` | `concept`, `comparison` or `scenario` |
| `keywords` | Words that a good answer contains, separated by commas |
| `sources` | Web addresses, or `[title](address)`, separated by `\|` |

Questions you already have are skipped. Very similar ones are skipped too, unless you choose to add them. Similarity is judged by the words used, so the same question in quite different words is not noticed.

### Adding built-in questions

Add or edit a Markdown file in `server/content/study/`, and copy the form of an existing question. Restart Mockio, then run `npm run check:study` to check the sources.

## Spaced repetition and trends

Every weakness on **Progress** has a review schedule. Each independent pass moves it up a box and pushes the next review further out (1, 3, 7, 14, 30, 60 days); a miss brings it back the next day. With an interview date set, gaps shrink so everything gets another look first. **Practice next** picks the most overdue item.

**Progress → Trends** charts your scores per session, pace, filler words and thinking time, and how often each rubric skill was met earlier versus recently.

## My profile: interviews based on your resume

Open **My profile** and add your resume as a PDF. Mockio reads it on your computer, removes contact details it recognizes, and shows you the text. Delete anything else you want to keep private, then send it to your AI provider, which sorts it into jobs, projects and skills. Check the result and save it. You can also fill in the profile by hand, without any AI.

Interviews use the profile only after you save it. The interviewer then asks about your real work, and fresh recruiter, project and behavioral questions can refer to it.

- **Privacy:** the PDF is not kept. The saved profile is part of each interview prompt, and it is included in **Export JSON**.
- **Accuracy:** anything the AI returns that does not match your resume text is marked for you to check.

**Resume interview** on the Practice page asks only about your own jobs and projects: how something works, what you did yourself, and how you measured a result.

**Story bank** (the second tab in My profile) holds your answers to "Tell me about a time…". **Draft stories from my resume** writes one story for each job and project. It uses only what your resume says; anything missing becomes a question for you to answer. Your own stories are not changed.

## Roles

Choose **Job interview** on the Practice page and pick a role:

- **Fresher / Entry level:** programming basics, OOP, data structures, SQL and web basics, easy coding problems, and college projects. Grading expects a beginner, not production experience.
- **Senior Java Backend**, **SDE II**, **AI Engineer** and **Forward Deployed Engineer**, each with its own questions and rounds.
- **My role:** any other job. Type the title, level and main skills, or fill them in from your resume. The AI writes the technical, project and system design questions for it, so those rounds take a little longer to start. Without an AI provider, general questions are used.

## Notes from your PDFs, with chat, quiz, Excel and PDF downloads

Open **Notes**, create a folder (for example "AI Infusion") and add PDFs to it. Mockio reads each one and writes interview notes: every term gets a definition, an example, a likely question and a full-sentence answer, with links to its pages in the PDF. You can search, edit and delete terms.

**Ask** (the second tab in a folder) is a chat about that folder. Answers link to the PDF pages they used and say when something is not in your PDFs and comes from the model's general knowledge. It understands follow-up questions, and can quiz you and grade your answers. The conversation is saved until you clear it, and you can download it as a PDF.

**Quiz** (the third tab) asks 5, 10 or 20 questions from the whole folder or one PDF, part multiple choice and part short written answers that the AI grades. After each answer you see an explanation and a link to the page. Terms you miss come back for review after 1, 3, 7, 14, 30 and 60 days, or sooner if you set an interview date, and the Practice page tells you when some are due. Without an AI provider, the quiz is multiple choice made from your notes.

**Mock interview on your notes** is a spoken interview on the topics in a folder, with follow-up questions. Start it from the Quiz tab, or choose **My notes** on the Practice page. Weak answers go to **Progress**, where a retest asks a new question from the same folder.

**Download PDF** saves the folder's notes as a document to read or print.

**Download Excel** creates one file for the folder. The first tab, "All terms", has everything with duplicates merged; after it comes one tab per PDF. The file is made from your saved notes, so your edits are included and downloading never calls the AI.

**Rewrite notes** on a PDF writes its notes again. Terms you edited are kept.

- **Scans:** pages without readable text go through text recognition on your computer (English only). Pages that were hard to read are listed so you can check them. Handwriting usually does not work.
- **Privacy:** the PDF stays on your computer, but its text is sent to your AI provider, for notes, chat answers, quizzes and interviews. For confidential files, choose a local provider such as Ollama or LM Studio.
- **Long PDFs** are written section by section, and each section is at least one AI call. You can pause at any time. If a rate limit stops the work, press **Resume** later; finished sections are kept.
- **Accuracy:** examples the AI added are marked "AI-added". Answers that still look too short or incomplete after one rewrite are marked "check this" in the app and shaded amber in Excel.

## Voice and delivery feedback (free, offline)

When you speak an answer, the app records it in the browser and measures pace, thinking time, long pauses, pitch variation and whether your volume trails off. The feedback page shows a "How you sounded" section with a replay of each answer.

For accurate technical terms and filler-word counts, install local Whisper once:

```bash
./scripts/setup-whisper.sh   # builds whisper.cpp into ./tools and downloads base.en (~150 MB)
```

Whisper is used only for the verbatim text and filler words. Timing comes from the browser's own measurements, because Whisper's word timestamps were unreliable on this model. Recordings are stored in `data/audio/`.

## Data

Everything is saved in `data/db.json`: sessions, loops, progress, stories, notes, quizzes, your profile and settings. Use **Settings → Export JSON** to back it up. Uploaded PDFs are in `data/notes/` and recordings in `data/audio/`; the JSON backup does not include those files. The app listens only on 127.0.0.1.

## Changing the code

Run `npm run dev` instead of `npm run build` and `npm start`. The server restarts and the page refreshes whenever a file changes. A restart pauses a PDF that is being processed, and you can resume it.

## Running the tests

```bash
npm run build && npm run e2e          # API end-to-end checks, demo interviewer
E2E_AI=1 npm run e2e                  # plus a Claude drill and a web-searched fresh question (uses your plan)
E2E_AI=1 E2E_AI_CODING=1 npm run e2e  # also generates and validates one coding problem
```

## Where the code is

See [docs/ARCHITECTURE.md](ARCHITECTURE.md) for how the pieces fit together, with diagrams.

- `server/content/`: question bank, skills and rubric, coding problems with Java test harnesses, customer briefs, starter stories
- `server/engine/`: question selection, demo interviewer, Claude CLI provider, session lifecycle, progress and Practice next
- `server/content/study/`, `server/engine/study.ts`: Study Hub questions, progress and imports
- `server/content/profiles.ts`: interview styles
- `server/engine/generate.ts`: web-searched / JD-tailored question generation, coding-problem validation, loop-from-JD
- `server/engine/trends.ts`: per-session scores, delivery metrics and skill hit rates over time
- `server/engine/resume.ts`: resume reading and the background given to interviews
- `server/engine/notes.ts`, `server/pdf.ts`: PDF notes and text recognition
- `server/engine/notesChat.ts`, `server/engine/quiz.ts`: chat and quizzes about a notes folder
- `server/engine/sources.ts`, `server/engine/stories.ts`: interviews on your resume or notes, and story drafts
- `server/engine/roles.ts`: the custom role, and the level that questions and grading aim at
- `server/excel.ts`, `server/notesPdf.ts`: Excel and PDF downloads
- `server/codeRunner.ts`: runs Java, Python and JavaScript solutions against the tests (local toolchains, timeouts)
- `web/`: React UI (Practice, Interview room, Review, Progress, Notes, My profile with the Story bank, Settings)
