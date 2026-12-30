<div align="center">

# 🎤 MOCKIO

### Bomb it here. Nail it there.

<img src="docs/hero.svg" width="760" alt="A mock interview in Mockio: a vague answer gets No hire on Monday, and a precise one gets Strong hire on Tuesday">

You practiced in the shower. You were brilliant.<br>
The shower did not ask a follow-up question.

**Mockio is a mock interviewer that runs on your computer, asks "why?" one more time than you'd like, and tells you the truth.**

</div>

- 🎯 **Any job.** Fresher, backend, SDE II, AI engineer, or whatever you type in
- 📄 **It reads your resume.** Yes, even the part you hoped nobody would ask about
- 📚 **Feed it PDFs.** Get study notes, a quiz, and an interview on them
- 💻 **Real coding rounds.** Your code runs. Or it doesn't, and now we both know
- 🗣️ **It hears how you talk.** Pace, long pauses, and (with a small add-on) every "um"
- 🔁 **It remembers.** Weak topics come back until you stop getting them wrong
- 🏠 **Your files stay home.** Saved on your computer, with no Mockio account

## Choose your interviewer

⚖️ **Balanced** · firm but fair, has had lunch<br>
🏢 **Big Tech** · "and how does that scale?"<br>
🚀 **Startup** · needs you to have started yesterday<br>
🏦 **Enterprise / fintech** · would like to see the audit log<br>
🤝 **Customer-facing** · is the customer, and is not happy

## Get it

You need [Git](https://git-scm.com), [Node.js 22.13+](https://nodejs.org), and Chrome or Edge if you want to talk out loud.

```sh
git clone https://github.com/smoumita19/mockio.git
cd mockio
npm install
npm run build
npm start
```

1. Open **http://localhost:5174**.
2. Pick a role and press **Start interview**.
3. Say "great question" to buy time. It won't work, but it's tradition.

Python and Java coding rounds also need Python 3 or a JDK. JavaScript just works.

## Give it a brain

Mockio works without AI, but then it's reading from a script. For real follow-ups and proper feedback, open **Settings → AI provider**:

🆓 **Free** · Google Gemini or Groq, with a free key and daily limits<br>
🔒 **Free and private** · Ollama or LM Studio, on your own computer<br>
🤖 **Already have a Claude plan?** · Claude Code CLI, no key needed

[Get a free key, step by step](docs/GUIDE.md#ai-provider). An online AI receives your answers, saved profile and PDF text so it can do its job. A local one keeps them on your computer. The optional [natural voice](docs/GUIDE.md#natural-interviewer-voice-optional) sends the interviewer's lines to Google. Speech typed out by Chrome or Edge may go through the browser maker's service.

## Already in the box

| Feature | What you get |
|---|---|
| 🎤 **Interviews** | Recruiter, coding, technical, system design, project and behavioral rounds. One at a time, or a full multi-round loop |
| 🎚️ **Two modes** | Mock (no mercy until the end) or coaching (hints when you're stuck, and a pause button) |
| 🔊 **A voice that sounds human** | Pick one of six natural voices with a free Gemini key (optional). No key? Your computer's own voice does the talking |
| 🧑‍💻 **Five roles, plus yours** | Fresher, Java backend, SDE II, AI engineer, forward deployed engineer, or type in any job |
| 📄 **Resume** | Interviews about your own work, and story drafts for "Tell me about a time…" |
| 📖 **Study Hub** | Your own prep sheets from Excel, CSV or Google Sheets: Mockio works out each tab's layout, keeps your progress when you import again, and handles multiple-choice quizzes. Plus a starter pack of 149 questions on Java, Spring, SQL, microservices and Kafka. Test yourself, teach a question to an AI learner to see if you really understand it, track what you know, and be interviewed on them. A picture of every answer, and Anki-style flip cards you can export to Anki |
| 📚 **Notes from PDFs** | Scans too. Search, chat, quiz, mock interview, and PDF or Excel download |
| 🔎 **Fresh questions** | Written from a web search, a company name or a job description |
| 💻 **Coding** | Java, Python and JavaScript, run against real tests |
| 📊 **Feedback** | Scores, what was missing, how you sounded, and trends over time |
| 🔁 **Review schedule** | Weak skills and quiz terms come back after 1, 3, 7, 14, 30 and 60 days |

## On the to-do list

Plans, not promises. No dates, because we've all been in that standup.

- [ ] 🎯 **Study material written for you:** answers for your sheet's questions, shaped by your target role and your resume
- [ ] 🗂️ **Notes and Study Hub in one place**, with PDFs as just another source
- [ ] 🖍️ **A whiteboard** for system design rounds
- [ ] 🌍 **More languages** for speaking and for scanned PDFs (English only today)
- [ ] ⌨️ **More coding languages**, such as C++, Go and TypeScript
- [ ] 📝 **Notes from more places:** Word files, slides and web pages
- [ ] 📦 **One-click install**, no terminal needed
- [ ] 💾 **Full backup**, including your PDFs and recordings

Want one of these first, or something else? [Vote or suggest it here](https://github.com/smoumita19/mockio/issues).

## Join in

Did it ask something ridiculous? [Tell us](https://github.com/smoumita19/mockio/issues). Want to see how it works? Open the [guide](docs/GUIDE.md) or the [architecture](docs/ARCHITECTURE.md).

<div align="center">
<br>

**Made for people who thought of the perfect answer on the way home.**

<sub>© 2026 smoumita19 · Free to use, not to sell · [License](LICENSE) · [Guide](docs/GUIDE.md) · [How it works](docs/ARCHITECTURE.md)</sub>

</div>
