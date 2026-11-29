<div align="center">

# 👁️ Nayan
<img width="1241" height="727" alt="image" src="https://github.com/user-attachments/assets/69a0cfdf-c927-4c13-a9d0-22886e52e6bd" />



### Say one sentence. Nayan sees, reads and guides you aloud, in English, Hindi and Marathi.

A hands-free, voice-first camera assistant for blind and low-vision people in India. Point your phone at a ₹ note, a medicine strip or a food label and just ask. No menus, no tapping through screens.

![Voice](https://img.shields.io/badge/voice-EN%20%C2%B7%20%E0%A4%B9%E0%A4%BF%E0%A4%82%20%C2%B7%20%E0%A4%AE-orange)
![Docker](https://img.shields.io/badge/run-docker%20compose%20up-2496ED)
![Keys](https://img.shields.io/badge/API%20keys-optional-2ea44f)
![License](https://img.shields.io/badge/license-Apache%202.0-lightgrey)

**Hackathon theme:** Everyday access for all  ·  **Core flow:** *"Read this"*  ·  **Built by voice** with [Wispr Flow](#built-by-voice-how-we-used-wispr-flow)

[Quick start](#quick-start-no-keys-needed) · [Try it in 60 seconds](#try-it-in-60-seconds) · [How it works](#how-it-works) · [Fallbacks](#fallbacks-when-things-fail) · [Dependencies](#what-it-depends-on)

<!-- TODO: add links -->
**Demo video:** `https://youtube.com/shorts/fxd28rrLzUA?feature=share`  ·  **Live app (optional):** `<https://nayan-mu.vercel.app>`

</div>

---

## The problem

Today, a blind or low-vision person who wants to know "which note is this?" or "when does this medicine expire?" has two options: ask a sighted person, or open an app and tap through menus and channels with a screen reader. Both are slow, and the second is hard when your hands are full or the app is not in your language.

## The solution

Nayan replaces the menus with **one spoken sentence**.

> **"Read this."**  →  Nayan guides the camera, reads the item, checks it, and answers aloud in the language you spoke.

- **Rupee notes:** "Yeh kaunsa note hai?" → "This is a ₹500 note."
- **Medicine strips and packs:** the name and expiry date are read out, and the app checks the date itself: *valid* or *expired*.
- **Food labels and simple bills:** MRP, amounts and due dates.
- **Follow-ups without re-scanning:** "Aur expiry kab hai?" works from the last read.

### Everyday tasks, hands-free

Beyond reading labels, Nayan is a voice helper for daily activities. Making a cup of coffee? Ask *"Where is the cup?"* or *"Is the coffee jar in front of me?"* and Nayan describes what the camera sees and tells you which way to move ("about two steps to your left"), so you can find the cup, the coffee and the kettle by voice.

> Everyday-task help runs on the live camera Q&A and short-term visual memory (it remembers what the camera saw in the last two minutes, so you can ask *"Where did I see the kettle?"*). Nayan describes and locates things; it does not control appliances. It is an aid, not a safety system. Do not rely on it around heat, knives or other hazards.

---

## Quick start (no keys needed)

Requirements: [Docker Desktop](https://www.docker.com/products/docker-desktop/).

```bash
git clone <your-repo-url>
cd <your-repo>
docker compose up --build
```

Then open **http://localhost:3000** in Chrome or Edge.

- Use `localhost`, not `0.0.0.0` or a LAN IP. Browsers only allow camera and microphone on `localhost` or HTTPS.
- **No API keys and no `.env` file are needed.** Without keys, Nayan starts in **Demo Mode** (sample results, clearly labelled).
- Stop with `Ctrl+C`, then `docker compose down`.

### Optional: enable live AI

Live camera understanding uses Google Gemini; premium Indian-language voice uses Gnani. Both are optional.

```bash
cp .env.example .env      # then add your own keys
docker compose up --build
```

| Variable | Required | Purpose |
| :-- | :-- | :-- |
| `GEMINI_API_KEY` | No | Live vision: reading items, scene narration, visual Q&A |
| `GNANI_API_KEY` | No | Gnani Prisma speech-to-text and Timbre voice. Falls back to browser speech |
| `RATE_LIMIT_PER_MIN` | No | Per-IP request limit per minute (see `.env.example` for the default) |

Placeholder values from `.env.example` are treated as "not set". Keys are only ever used on the server and never sent to the browser. You can also paste your own keys into the collapsed **Manual API keys** box in the app (stored in your browser only).

---

## Try it in 60 seconds

1. Run the quick start above and open http://localhost:3000.
2. A banner says live keys are not set. Tap **Try demo**.
3. Tap the **₹500 note** sample (or say *"Yeh kaunsa note hai?"*). Nayan answers aloud and shows captions.
4. Tap the **expired medicine** sample and ask for the expiry. The app says it is expired, computed from the date by code, not guessed by the model.
5. Switch **EN / हिं / म** in the header. Answers follow your language.

With keys and a camera, say *"Read this"* while pointing at a real note or strip. If the picture is blurry or dark, Nayan tells you how to adjust ("thoda peeche jaaiye", "roshni kam hai").

---

## What's new 

This round turns the earlier voice camera guide into a focused, testable "Read this" flow and makes it runnable by anyone with one command.

| Area | What was built | Where |
| :-- | :-- | :-- |
| One-command packaging | Dockerfile, `docker-compose.yml`, `.dockerignore`, health check | `Dockerfile`, `docker-compose.yml`, `api/health.ts` |
| Keyless boot | App starts with no keys; no futile API polling; status banner | `src/services/keyStatus.ts`, `src/App.tsx` |
| **Read this** flow | High-res still capture, intent detection (EN/HI/MR/Hinglish), strict-JSON read endpoint | `src/services/readFlow.ts`, `server/readResponse.ts`, `api/gemini/read.ts` |
| Checks done in code | Currency whitelist, expiry parsing, confidence gating, pharmacist reminder | `server/readResponse.ts`, `src/services/readFlow.ts` |
| Voice-guided framing | On-device blur/brightness check and spoken camera guidance | `src/vision/quality.ts`, `src/vision/guidedCapture.ts` |
| Demo Mode | Sample items with labelled demo results, no API calls | `src/demo/demoMode.ts`, `public/demo/manifest.json` |
| Fallback layer | Browser speech, photo upload, suggested-question chips, offline switch | `src/audio/speechFallback.ts`, `src/services/resilience.ts` |
| Server protections | Per-IP rate limit, 2 MB image cap, MIME and magic-byte validation | `server/security.ts` |

The earlier base (voice capture with barge-in, Gnani clients, hazard-first narration, visual memory) was built before this round and is reused.

---

## Built by voice: how we used Wispr Flow

Nayan is a voice-first product, so we built it voice-first too. We used **[Wispr Flow](https://wisprflow.ai)** to dictate our prompts to **Claude** instead of typing them: speaking the problem, the constraints and the acceptance checks, and letting Claude turn them into staged build prompts and reviews.

**Our workflow**

1. **Speak the brief.** We dictated the goal, the hackathon rules and what we wanted to avoid, in natural speech.
2. **Claude plans and judges.** Claude evaluated the idea like a hackathon judge, proposed the "Read this" flow, and wrote staged prompts (Docker and keyless boot, Read flow, guided framing, fallbacks and Demo Mode, docs).
3. **Build in stages.** Each staged prompt was run in an AI coding tool (Google AI Studio for the implementation, Codex for a codebase audit), and the results were checked against the checklist.
4. **Verify ourselves.** We ran lint, tests, the Docker build and the browser checks on our own machines before moving on.

**What Wispr Flow contributed**

- Long, detailed prompts took minutes to speak instead of much longer to type, which mattered under a three-day deadline.
- `<e.g. we dictated in Hinglish and it handled the mixing of Hindi and English words>`
- `<e.g. roughly N prompts, or N% of our prompts, were dictated this way>`
- It matched the product's own idea: **voice instead of typing and menus**. We experienced the same benefit our users do.

> Wispr Flow is a separate product by its makers; Nayan is not affiliated with or endorsed by them.

---

## Team contributions

| Who | Contribution |
| :-- | :-- |
| `Khushi Kumari ` | `backend development, documentation ` |
| `Jagmeet Singh` | ` frontend development,UI theme` |

**AI assistance, disclosed:** Claude (planning, evaluation, prompts and review), Google AI Studio and Gemini (implementation), Codex (codebase audit), and Wispr Flow (voice dictation of prompts). All outputs were reviewed and tested by the team. 

---

## How it works

```
Browser (React 19 + Vite + Tailwind CSS v4)
 ├── AudioCapture        → AudioWorklet VAD, 400 ms pre-roll, 16 kHz WAV, echo gating
 ├── Vision              → live thumbnail loop, 1280px still for reading, on-device quality check
 ├── Read flow           → intent detection → guided capture → validated result → spoken answer
 ├── Demo Mode           → labelled samples, no network
 └── Assistant state machine (barge-in invalidates all in-flight work)
        │
        ▼  /api/*  (Express in Docker, serverless handlers on Vercel)
 ├── POST /api/gemini/read      → structured JSON (category, fields, confidence)
 ├── POST /api/gemini/scene     → proactive narration
 ├── POST /api/gemini/question  → visual Q&A with short-term memory
 ├── POST /api/gnani/stt | tts  → Gnani Prisma / Timbre
 └── GET  /api/health           → non-secret status, used by the Docker health check
```

**Design choices that matter**

- **The model does not decide the facts that matter.** It returns structured fields. Code validates the currency denomination against a whitelist, parses the expiry date, compares it with today's date and builds the spoken sentence in your language.
- **It says when it is unsure.** Low confidence means it asks you to retake instead of guessing. Medicine answers always remind you to confirm with a pharmacist.
- **Language never drifts.** The reply language is locked to the language you spoke, every turn.
- **Interruptible.** Talk over Nayan at any time. Speech stops and stale requests are cancelled.

---

## Fallbacks: when things fail

| If this fails | Nayan does this |
| :-- | :-- |
| No Gemini key | Starts in Demo Mode with clearly labelled sample results |
| Gemini slow, error or rate-limited | Tries a second model, then speaks a short retry message |
| No Gnani key or Gnani error | Uses browser speech and always shows captions |
| Speech recognition fails or microphone denied | Browser speech recognition, then suggested-question chips and a text box |
| Camera denied, missing or opened from a non-secure address | Photo upload and demo images |
| Offline | Spoken notice and Demo Mode |
| Abuse or too many requests | Per-IP rate limit and friendly messages |

---

## What it depends on

| Dependency | Used for | If it becomes costly or stops |
| :-- | :-- | :-- |
| Google Gemini | Live vision and reading | Second model fallback, per-IP rate limit, only call when the scene changes or the user asks; Demo Mode remains |
| Gnani Prisma and Timbre | Indian-language speech-to-text and voice | Browser speech and captions take over automatically |
| Browser speech APIs | Fallback voice and recognition | Chips, text box and captions |
| Docker, Node, React | Packaging and app | Standard open-source tooling |

Cost control: keys live on the server, requests are rate-limited, images are capped at 2 MB, and the live camera loop calls the model only when the scene changes meaningfully.

---

## Who it is for

- **Blind and low-vision people** who want eyes-free help in their own language.
- **Family members and caregivers** supporting independent living.
- **Anyone with their hands full** who wants to ask instead of tap.

<!-- TODO: add a sourced figure for the number of blind and low-vision people in India (for example from WHO or the National Programme for Control of Blindness) and cite it here. -->

## Launch plan

1. **Pilot** with blind schools and NGOs in Pune and Maharashtra (Hindi and Marathi first), collecting feedback on pacing and wording.
2. **Install without an app store:** web app that works in the browser on any Android phone, shareable by link.
3. **Grow** through NGOs, rehabilitation centres and community accessibility groups; free for users.
4. **Add** more Indian languages and an offline mode once the pilot shows what people use most.

---

## Accessibility

- Live captions use `aria-live`, high contrast and large text.
- All buttons are at least 44 px; visible keyboard focus.
- Whole-screen voice control: tap anywhere to talk; double-tap for Quiet mode.
- Every spoken message also appears as a caption.

## Privacy

Camera frames and audio are processed in memory to answer your request. Nayan does not store images or recordings and does not log them. API keys stay on the server.

## Known limitations

- Readings can be wrong, especially for small print, glare or curved packaging. Nayan asks you to retake when it is unsure.
- Hindi and Marathi sample strings in Demo Mode are marked for proofreading by native speakers.
- Browser speech voices for Hindi and Marathi depend on your device.
- It has not yet been tested with blind and low-vision users. That is the next step in the pilot.
- Hazard narration (stairs, vehicles) is a bonus feature from the earlier base and should not be relied on for safety.

---

## Development

```bash
npm install --legacy-peer-deps
npm run dev      # Express + Vite on http://localhost:3000
npm run lint     # tsc --noEmit
npm test         # unit tests (node:test via tsx)
npm run build    # production build to dist/
```

```text
├── api/            Vercel handlers (health, config, gemini/*, gnani/*)
├── server/         Express routes, Gemini fallback, read validation, security
├── src/
│   ├── audio/      VAD, capture, player, browser speech fallback
│   ├── demo/       Demo Mode
│   ├── services/   Gemini, Gnani, read flow, key status, resilience
│   ├── state/      Assistant state machine and language detection
│   ├── vision/     Camera, frames, quality check, guided capture
│   └── App.tsx     Single-screen voice-first app
├── public/demo/    Sample items and manifest for Demo Mode
├── Dockerfile · docker-compose.yml · .env.example
```

## Credits

Built by `Khushi Kumari & Jagmeet Singh` for the voice-first hackathon (Round 2), with prompts dictated using Wispr Flow.
Voice by Gnani.ai (Prisma and Timbre). Vision and reasoning by Google Gemini.

## License

Apache License 2.0.
