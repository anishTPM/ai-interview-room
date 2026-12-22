# AI Interview Room

Practice job interviews with a live AI interviewer. Paste a job post, share your résumé, talk to a video avatar, and get a scored report.

**Live demo:** https://ai-interview.apps.anish3d.com (needs an access code) · Built on [Agora Conversational AI Engine](https://www.agora.io/en/products/conversational-ai-engine/) with an [Anam](https://anam.ai) avatar · MIT licence

![Interview Room home page](docs/screenshot-landing.webp)

A practice interview that feels like a real interview. You paste the job description and meet your interviewer, who asks for your resume. You watch them read it, and then they interview you for that exact role. When you finish, you get an honest report.

Built on **Agora Conversational AI Engine** (voice agent: speech recognition, LLM and text to speech, in an Agora RTC channel), with an optional **Anam** realistic video avatar.

## The flow

0. **Check in with an access code.** Every interview needs a code. The code sets the length and the number of questions: Quick (5 min, 2 questions) or Standard (10 min, 4 questions). Questions are kept easy, answerable in 30 to 60 seconds. The page shows which interview rooms are free, how many people are waiting, and how many interviews have been held.
1. **Job description first.** Paste the job post. The server extracts 6–10 requirements (JD1…JDn) that the interview is assessed against.
2. **Meet the interviewer.** The agent joins the call, greets you, makes a little small talk and asks for your resume. The *Share resume* button pulses.
3. **The resume handoff.** The page flies across to the interviewer, who "reads" it: a scan line, then a checklist (Reading → Matching to JD → Preparing questions). Then the facts they circled appear (R1…Rn). Meanwhile the server:
   - parses the PDF,
   - asks the LLM for a question plan where **every question is tied to one JD point, and usually one resume fact**, with a *why* and *what to listen for*,
   - swaps the agent's brief mid-call (`/update`) and makes it say the opening and Q1 (`/speak`).
4. **The interview.** The interviewer is warm and human: short turns, specific reactions, reassurance if you're stuck. Each main question gets **at most 2 follow-ups**, and only when the answer lacks ownership, examples or results.
5. **Report.** Overall score and hiring signal, competencies, communication, and for each question a STAR breakdown, strengths, gaps and "how to make it a 5". It also shows JD coverage and Agora call analytics.

## Access codes, the timer and the counters

- Codes live in `data/codes.json`; counters in `data/stats.json` (set `DATA_DIR` to move them). The first start creates two starter codes (Quick and Standard) and prints them in the server log.
- The clock starts when the visitor enters the room. With one minute left the interviewer is told to wrap up, at 20 seconds she says goodbye, and at zero the agent is stopped. The visitor sees the countdown the whole time.
- At most `MAX_LIVE_SESSIONS` interviews run at once (default 2). Anyone else joins a waiting line, sees their place, and is let in automatically; their timer starts only when they're in.
- **Admin page:** open `/admin` and enter `ADMIN_TOKEN` from `.env`. Issue codes (minutes, questions, max uses, expiry, optional custom code), switch them off or delete them, see who is in a room right now and stop a session.
- **Video trial on the demo's minutes:** with the site's Anam keys, the video interviewer is a 90-second trial with one question and no small talk. Set its avatar (and name) on the admin page. Keys can be added there or as `ANAM_API_KEY_2`, `ANAM_API_KEY_3`… The server counts minutes per key each month and uses the first key with enough left.
- **Visitors' own Anam key:** for a full-length video interview, a visitor pastes their own Anam key, picks one of their avatars (its name becomes the interviewer's name), and the minutes come from their account. The key is used for that one interview and never stored.
- **Interviewer previews:** the ready step shows the video avatar's picture, the illustrated interviewer and the speaking orb moving, and asks for the illustrated or voice interviewer's name.
- **Code in the link:** `https://your-site/?code=T10-ABC-DEF` fills in the access code.
- **Deploying:** Docker / Coolify steps are in [INSTALL.md](INSTALL.md); a plain Node + nginx + systemd setup is in [deploy/DEPLOY.md](deploy/DEPLOY.md). HTTPS is required for the microphone.

## The side panel (live)

| Tab | What it shows |
|---|---|
| Transcript | Live captions for both sides. Each interviewer turn is tagged `Q3` or `Q3 · follow-up 1/2`, with what the follow-up probes |
| Questions | Every planned question, with the JD point and resume fact it came from, the follow-ups used, and what a good answer contains |
| Call | Interviewer response time (you stop talking → they start; median and p90, per turn), network quality, RTT, audio delay and loss, avatar resolution, fps and bitrate |
| Delivery | Talk ratio, words per minute, filler words, pause before answering, answer depth per question |

## Run it

```powershell
npm install
copy .env.example .env   # fill in keys (see below)
npm run dev              # web on http://localhost:5173, API on :3001
```

Or with Docker: `docker compose up -d --build` with a filled-in `.env` beside `docker-compose.yaml` (see [INSTALL.md](INSTALL.md)).

**Without any keys** it runs in *rehearsal mode*: an animated interviewer, browser speech (Chrome or Edge), and offline sample questions and report, so you can click through everything.

| Key | Needed for |
|---|---|
| `AGORA_APP_ID`, `AGORA_APP_CERTIFICATE` | RTC channel and tokens |
| `AGORA_CUSTOMER_ID`, `AGORA_CUSTOMER_SECRET` | Conversational AI REST API (enable ConvoAI in the Agora console) |
| `LLM_API_KEY` (+ `LLM_URL`, `LLM_MODEL`) | Interviewer brain, question plan, report. Any OpenAI-compatible endpoint |
| `TTS_VENDOR`, `TTS_PARAMS_JSON` | Interviewer voice (Murf example included) |
| `ANAM_API_KEY`, `ANAM_AVATAR_ID` | Realistic video avatar. Pick a **half-body** avatar in Anam Lab if you want visible hand movement |
| `ADMIN_TOKEN` | The `/admin` page |
| `OWNER_NAME`, `OWNER_URL`, `OWNER_LINKEDIN` | Optional "designed and built by" credit on the page, with links to a website and a LinkedIn profile |
| `POSTHOG_KEY`, `POSTHOG_HOST` | Optional [PostHog](https://posthog.com) page analytics: cookieless, page views only, loaded after the page |
| `POSTHOG_PERSONAL_API_KEY`, `POSTHOG_PROJECT_ID`, `POSTHOG_APP_HOST`, `POSTHOG_SINCE` | Optional "people here now" and "page views so far" on the home page, queried on the server (cached 60 s) |

Live mode turns on automatically when the Agora, LLM and TTS keys are present.

## Checks

Run all of them before calling a change done:

```powershell
npm run check        # lint, type check, tests, production build
```

| Command | What it does |
|---|---|
| `npm run lint` | ESLint, with the React hooks rules |
| `npm run typecheck` | TypeScript checks the plain JavaScript (`checkJs`), no build step |
| `npm test` | Node's built-in test runner: access codes, Anam key switching, saved progress, and an offline server run through the waiting line, refresh-and-rejoin and ended interviews |

Tests never touch real data or paid services: each one uses a temporary data folder and blank keys, so the server runs in rehearsal mode.

## Structure

```
server/
  index.js     routes: session → join → resume → classify → end (+ rehearsal reply)
  agora.js     RTC tokens, ConvoAI join / update / speak / leave
  prompts.js   interviewer persona, question plan, turn labelling, report rubric
  llm.js       OpenAI-compatible client
  mock.js      offline fallbacks
src/
  lib/liveSession.js       Agora RTC client, data-stream transcripts, stats, latency
  lib/rehearsalSession.js  browser speech fallback with the same events
  lib/coach.js             speaking metrics
  components/              Landing (code check-in + job post), Room, ResumeHandoff, IllustratedInterviewer,
                           Panels, Report, Admin, Marks (icons, ribbon, stamps)
server/store.js            access codes and usage counters (JSON files in DATA_DIR)
```

## Versions

Releases follow [Semantic Versioning](https://semver.org) and are listed in [CHANGELOG.md](CHANGELOG.md). The version is set in `package.json`; the page's footer and `/api/config` show the one that is running.

## Notes and limits

- The ConvoAI request shapes (`/join`, `/update`, `/speak`, `/leave`, avatar `vendor: "anam"`) follow Agora's AstroVani sample and have been run against live keys.
- Anam drives facial expressions and lip-sync. Gestures depend on the avatar you choose. The built-in illustrated interviewer has its own behaviour: it blinks, breathes, nods while you talk, gestures while speaking, rests a hand on its chin while thinking, and holds your resume while reading.
- Question and follow-up tagging uses one small LLM call per interviewer turn.
- Sessions live in memory, so a server restart ends them (running agents are stopped on the next boot). Codes and counters are on disk and survive restarts.
- Anam's free plan gives about 30 minutes a month and may cap each session at a few minutes; check your plan before running longer interviews.
- Fonts (Young Serif, Literata, Figtree) are self-hosted from npm packages.

## Credits and licence

Designed and built by [Anish](https://anish3d.com). Released under the [MIT licence](LICENSE). Part of the [Agora Recipes](https://github.com/AgoraIO-Community/agora-recipes) community catalog.
