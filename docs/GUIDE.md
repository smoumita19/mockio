# Mockio guide

Everything the [README](../README.md) leaves out.

- [AI provider](#ai-provider)
- [Fresh questions (web search, company, JD)](#fresh-questions-web-search-company-jd)
- [Mock and coaching modes](#mock-and-coaching-modes)
- [Interview styles](#interview-styles)
- [Coding in Java, Python or JavaScript](#coding-in-java-python-or-javascript)
- [Study Hub](#study-hub)
- [Spaced repetition and trends](#spaced-repetition-and-trends)
- [My profile: interviews based on your resume](#my-profile-interviews-based-on-your-resume)
- [Roles](#roles)
- [Notes from your PDFs, with chat, quiz, Excel and PDF downloads](#notes-from-your-pdfs-with-chat-quiz-excel-and-pdf-downloads)
- [Voice and delivery feedback (free, offline)](#voice-and-delivery-feedback-free-offline)
- [Natural interviewer voice (optional)](#natural-interviewer-voice-optional)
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

## Mock and coaching modes

- **Mock** works like a real interview: follow-up questions, no hints, no pausing, and feedback only at the end.
- **Coaching** gives a short note after each answer, and up to four hints per question when you ask for them. The feedback says what help you used.

**Pause** is next to the timer, in coaching only. It stops the timer, the recording and the reading aloud, and locks the answer box and hints until you press **Resume**. The question, code editor and notes stay open. The pause and the text of your unsent answer are saved, so you can reload or come back another day, but a voice recording you have not submitted is lost if you reload. Paused time does not count in the feedback.

In both modes the interviewer talks like a person: a greeting, a short reaction to what you said, and a line that leads into the next question. In mock mode the reactions are neutral and do not tell you how you did. The reactions come from your AI provider; without one you get simple set phrases between questions.

## Interview styles

Pick **Balanced**, **Big Tech**, **Startup**, **Enterprise / fintech** or **Customer-facing**. A style changes which questions are picked, how the interviewer probes and how strictly the round is graded. A target company name steers question search and the interviewer's tone; the app never claims to be that company.

## Coding in Java, Python or JavaScript

Coding rounds offer Java (needs a JDK), Python (needs `python3`) and JavaScript (runs on the app's Node). Switch language inside the round; your code is kept per language. Set the default under **Settings → Coding**.

## Study Hub

**Study Hub** holds your own study material, from spreadsheets you import and questions you write, next to a starter pack of interview questions on Core Java, Spring and Spring Boot, databases and SQL, and microservices with Kafka. The starter pack is aimed at engineers with about five to seven years of experience. Turn it off with **Starter pack** at the top; your progress on it is kept. Material is grouped by subject, topic and subtopic. Studying needs no AI and no internet; only pictures, AI-written flip cards and **Teach it** do.

- **Quick** shows the idea in plain words and the full interview answer, with details and follow-ups you can open. **In depth** opens everything. **Test myself** hides the answer until you have tried, and then asks how you did.
- Reading a question does not count as progress. Rate yourself after **Test myself**, or set your confidence under the answer. **Mastered** is earned by passing three reviews, each on or after its due date.
- **Teach it**, in **Test myself**, checks whether you really understand a question. See [Teach it](#teach-it).
- **Mock interview** asks questions from your current list, starting with those that need revision. With an AI provider, the result also updates your review dates.
- **Multiple-choice** questions show their options first. Pick one, by clicking or with `1` to `4`, and Mockio marks it and records the result.
- **New question** adds one of your own, as a normal or multiple-choice question. **Edit** changes any question that is not built in.
- Keys: `/` search, `j` and `k` next and previous, `b` bookmark, space to show the answer, and `1` `2` `3` to rate it.

### Teach it

Open a question, choose **Test myself**, then **Teach it**. An AI learner asks you to explain the question from the start, by voice or typing, and asks questions back. It needs an AI provider and makes about one request per reply.

- The side panel counts the points you have explained. The others stay hidden, so that you have to remember them.
- If you say something wrong, the learner asks a question that shows the problem. After two failed tries it explains.
- **I'm stuck** gives a nudge, then a clue, then the explanation. That point then counts as explained with help.
- At the end you give the whole answer in about 60 seconds. **Skip to my interview answer** goes there directly; points you have not explained count as missed.
- The result sets your next review date: **Got it** (every point, without help), **Partly**, or **Missed it** (the main idea was missing). **Stop early** keeps the session and changes nothing.

### Pictures

With an AI provider connected, **Draw a picture** under the plain-words part of an answer draws a **picture** of the thing itself, not a chart of steps: a hash map as its array of buckets with entries chained inside, the JVM as stack and heap with objects in them, two threads as lanes over time, or two lists side by side for “ArrayList vs LinkedList”. Colour means something: indigo for the key idea, coral for a problem or cost, green for the good path. Three numbered markers show where to look, in order, and the numbered notes under the picture explain them.

Nothing is drawn until you ask. A picture takes about half a minute, and is kept, so it is drawn only once. **Draw pictures** at the top draws every picture in your current list (after search and filters) in the background, two at a time, while you do something else; the count shows how many are left, and **Stop** cancels the rest. Pick a subject first to draw only your own questions. Click it to see it full screen. **Draw another** asks for a new one. Pictures are drawn by AI from the answer, so check them against it.

If your own material has a diagram, Mockio shows that instead and draws nothing: a **Diagram** column in a spreadsheet, or the **Diagram** box when you write or edit a question. It can be [Mermaid](https://mermaid.js.org) text, a picture drawn with characters, or a link to an image.

### Flip cards

**Flip cards** turns the questions in your current list (after search and filters) into Anki-style cards. You see the front, say the answer, flip it with a click or space, and rate how well you remembered: **Again** (`1`, back in ten minutes), **Hard** (`2`), **Good** (`3`) or **Easy** (`4`). Each card has its own schedule of 1, 3, 7, 14, 30 and 60 days, shortened before your interview date. A round shows the cards that are due, then a few new ones; choose how many new cards per round.

At first, each question gives a card for itself and one for each follow-up, with the whole answer on the back. **Write small cards with AI** splits each answer into 3 to 6 cards, one idea each, from what the answer says. Questions without an answer get no cards. On the back of a card, **Show the picture** (`d`) shows the question's picture.

**Export to Anki** saves the cards of the current list as a text file. In Anki, choose **File › Import** and pick it: the front, the back and tags for the subject and topic are filled in.

The answers were written by AI. Their main facts were checked against the linked sources, but no human expert has reviewed them. After you have checked one, press **I checked this answer**.

### Importing a spreadsheet

**Import** reads an Excel file (.xlsx), a CSV file, or a Google Sheets link. Spreadsheets are laid out in many ways, so Mockio looks at each tab on its own:

1. **Tabs.** You see every tab with what Mockio thinks it holds: questions and answers, revision cards (a term or comparison with notes, such as “ArrayList vs LinkedList”), multiple choice, or nothing to import. Untick the tabs you don't want.
2. **Columns.** Mockio finds the row of column names, even below a title, and matches each column by its name and by what its cells hold: question, answer, simple explanation, topic, priority, status, links, answer options, diagram and more. Open **Columns** to change any match, and set the subject and the default topic.
3. **Preview.** Every row is listed as new, changed since the last import, already imported, edited by you in Mockio, already in the Study Hub, close to a question you have, or with problems. Tick the rows to import.

Some things Mockio handles by itself:

- **Topics:** a topic merged over several rows, or a short heading row above a group of questions, sets the topic of those rows.
- **Quiz answers:** in a quiz tab, the right answer and explanation are read even when they exist only inside formulas, like `IF(F4="A","Correct","Try again")`.
- **Status:** a status column (“Learning”, “Completed”, “Needs Revision”) sets your confidence on questions that are new to Mockio. You can change what each value means. After the first import, your progress in Mockio counts and the sheet no longer changes it.
- **Unanswered rows:** questions without an answer yet are imported too, so you can practise them and write the answer later.

**Importing the same sheet again** updates the questions that changed in it, also when a question was reworded in its row, and keeps their progress. Questions you edited in Mockio are left alone. Nothing is deleted when a row disappears from the sheet.

**Google Sheets** must be shared as “Anyone with the link can view”: click **Share** in Google Sheets and change **General access**. Mockio downloads the sheet as an Excel file, which keeps the formulas and dropdowns a CSV download loses. Only the link you paste is fetched, from Google. For a private sheet, use **File › Download › Microsoft Excel** and choose that file.

A question that matches one in the starter pack can still be ticked, to add your own version beside it.

### Importing a JSON or CSV file in Mockio's own format

**Import** also accepts a JSON file. Every question needs `technology`, `topic`, `question` and `answer`. A CSV file with these column names is read like any other spreadsheet. These are optional:

| Column | Value |
|---|---|
| `subtopic`, `simple`, `internals`, `example`, `code`, `alternatives` | Text |
| `pros`, `cons`, `mistakes` | Several values separated by `\|` or line breaks |
| `followUps` | `question :: answer`, separated by `\|` or line breaks. In JSON, a list of `{"question", "answer"}` |
| `difficulty` | `easy`, `medium` or `hard` |
| `levels` | `junior`, `mid`, `senior`, separated by commas |
| `type` | `concept`, `comparison`, `scenario` or `choice` |
| `choices`, `correct` | For `choice`: the options, and the number of the right one counted from 0 |
| `priority` | Your own label, such as `P0` or `High` |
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

## Natural interviewer voice (optional)

By default your computer's own voice reads the questions. For a voice that sounds like a person, go to **Settings → Voice** and choose **Natural voice (Gemini Live)**. It needs a free Gemini key: save one under **AI provider → Google Gemini**, then switch back to the AI you use. On a Mac you can keep the key in the Keychain instead (paste it when asked; it stays hidden):

```bash
security add-generic-password -U -a mockio -s mockio-gemini -w
```

- **Privacy:** the lines the interviewer and coach say are sent to Google, and they can quote your answers. Your microphone is not sent. On the free tier, people may review the text and Google may use it to improve its products.
- **Backup:** if Google cannot be reached, a limit is reached, or the voice does not keep to the question, your computer's voice reads the line and the page says why.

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
- `server/engine/studyExtras.ts`, `shared/studyCards.ts`: diagrams and flip cards
- `server/engine/teach.ts`, `web/pages/Teach.tsx`: teaching a question to the AI learner
- `server/engine/sheets.ts`, `server/xlsx.ts`: spreadsheet import: reading Excel files, recognising each tab, preview and re-import
- `server/content/profiles.ts`: interview styles
- `server/engine/generate.ts`: web-searched / JD-tailored question generation, coding-problem validation, loop-from-JD
- `server/voice.ts`, `shared/voice.ts`, `web/liveVoice.ts`: the natural interviewer voice
- `server/engine/trends.ts`: per-session scores, delivery metrics and skill hit rates over time
- `server/engine/resume.ts`: resume reading and the background given to interviews
- `server/engine/notes.ts`, `server/pdf.ts`: PDF notes and text recognition
- `server/engine/notesChat.ts`, `server/engine/quiz.ts`: chat and quizzes about a notes folder
- `server/engine/sources.ts`, `server/engine/stories.ts`: interviews on your resume or notes, and story drafts
- `server/engine/roles.ts`: the custom role, and the level that questions and grading aim at
- `server/excel.ts`, `server/notesPdf.ts`: Excel and PDF downloads
- `server/codeRunner.ts`: runs Java, Python and JavaScript solutions against the tests (local toolchains, timeouts)
- `web/`: React UI (Practice, Interview room, Review, Progress, Notes, My profile with the Story bank, Settings)
