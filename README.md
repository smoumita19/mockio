# Mockio 🎤

**Bomb the interview here, so you don't bomb the real one.**

Mockio is a mock interviewer that lives on your computer. It asks questions, listens to your answers, pokes at the weak spots, and then tells you honestly how it went. It never gets tired, and it never says "we'll get back to you".

## What it can do

- 🎯 **Interview you for a job.** Fresher, backend, SDE II, AI engineer, forward deployed engineer, or any job you type in.
- 📄 **Grill you on your own resume.** You wrote "improved performance by 40%". Mockio would like to know how.
- 📚 **Turn PDFs into study notes.** Then chat with them, take a quiz, or be interviewed on them.
- 💻 **Run your code.** Coding rounds in Java, Python or JavaScript, with real tests.
- 🗣️ **Listen to how you speak.** Pace, long pauses, and (with one extra install) every "um".
- 📖 **Build your stories.** Drafts for "Tell me about a time…", using only what your resume says.
- 🔁 **Remember what you got wrong.** Weak topics come back until you get them right.

## Get started

You need [Node.js](https://nodejs.org) 22.13 or newer, and Chrome or Edge if you want to talk instead of type.

```bash
npm install
npm run build
npm start
```

Open **http://localhost:5174**, pick a role and press **Start interview**. That's it.

For coding rounds in Python or Java, you also need Python 3 or a JDK. JavaScript works right away.

## Give it a brain

Without an AI, Mockio runs in demo mode: ready-made questions and simple grading. Connect one under **Settings → AI provider** for real follow-up questions and proper feedback:

| You want | Choose |
|---|---|
| Free | Google Gemini or Groq, with a free key and daily limits |
| Free and fully private | Ollama or LM Studio, running on your own computer |
| To use your Claude plan | Claude Code CLI, no key needed |

[How to get a free key, step by step](docs/GUIDE.md#ai-provider)

## Is my data safe?

Your sessions, notes and recordings are saved on your computer, in the `data/` folder. If you connect an online AI, your answers, saved profile and the text of your PDFs are sent to it so it can do its job. Ollama and LM Studio keep all of that on your computer. In Chrome and Edge, speech may be turned into text by the browser maker's online service.

## Want more?

- [Guide](docs/GUIDE.md): every feature, setting and free AI service
- [Architecture](docs/ARCHITECTURE.md): how it works inside, with diagrams

## License

© 2026 smoumita19. **Free to use, not to sell.**

You can use, change and share Mockio for anything noncommercial, such as practicing for your own interviews, studying or teaching. Keep the copyright notice when you share it. Selling it, or using it for a business, needs my permission first. The exact terms are in the [PolyForm Noncommercial License 1.0.0](LICENSE).

Now go practice. Good luck! 🍀
