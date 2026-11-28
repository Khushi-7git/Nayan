<div align="center">

# 👁️ Drishti AI

### A hands-free, voice-first camera guide for blind and low-vision users in India — in English, Hindi, and Marathi.

Point your phone ahead and walk, or hold up a rupee note, medicine strip, food label, or bill and say **"Read this"**. Drishti warns about hazards first, remembers what the camera saw moments ago, reads printed items aloud with expiry checks, and degrades gracefully with zero API keys, no camera, or offline connectivity.

[![Pitch](./PITCH.md)](./PITCH.md)
[![Demo Mode](#demo-mode--keyless-boot)](./README.md#demo-mode--keyless-boot)

![Tests](https://img.shields.io/badge/tests-109%20passing-brightgreen)
![TypeScript](https://img.shields.io/badge/TypeScript-3178c6)
![React](https://img.shields.io/badge/React-19-61dafb)
![Docker](https://img.shields.io/badge/Docker-ready-2496ED)
![Languages](https://img.shields.io/badge/voice-EN%20%C2%B7%20%E0%A4%B9%E0%A4%BF%E0%A4%82%20%C2%B7%20%E0%A4%AE-orange)
![License](https://img.shields.io/badge/license-Apache%202.0-lightgrey)

**Voice by Gnani Prisma v3.0 & Timbre v3.0 (Shivani) · Vision & Reasoning by Google Gemini · Single-command Docker & Keyless Demo Mode ready**

**[Try it in 30 seconds](#try-it-in-30-seconds)** · **[Demo Mode & resilience](#demo-mode--keyless-boot)** · **[Engineering deep dive](#engineering-deep-dive)** · **[Run locally](#run-it-locally)**

</div>

---

## Project status

Drishti AI is runnable end-to-end both **with live AI keys** (Express + Gemini Vision + Gnani STT/TTS) and **completely keyless** (`docker compose up --build` or `http://localhost:3000/?demo=1`) via a built-in Demo Mode and multi-layer browser/server fallbacks:

- **Core live loop:** Hazard-first proactive narration (`450 ms` frame diff loop), short-term visual memory (`VisualFrameMemory`), true `requestToken` barge-in, trilingual speech normalization, and per-turn language lock (`en`, `hi`, `mr`).
- **"Read this" printed-item assistant:** Voice-triggered capture for Indian rupee notes (`₹10`–`₹2000`), medicine strips/boxes (with `parseExpiry` date verification against the device clock), packaged food labels, and simple bills—backed by on-device image quality checks (`blurry` / `too_dark` / `too_bright` spoken guidance) before calling the server.
- **Keyless boot & Demo Mode:** Automatically enabled when `GEMINI_API_KEY` is omitted or offline, or explicitly via `?demo=1`. Includes 5 offline-ready samples in `public/demo/manifest.json` running through the same validation, expiry parsing, follow-up Q&A, speech synthesis, and caption pipeline without calling Gemini or Gnani routes.
- **Resilience & hardening:** 15 s Gemini abort timeouts + second-model fallback, `window.speechSynthesis` + caption fallback when Gnani is missing/unavailable, browser `SpeechRecognition` + suggested chips + typed question bar when mic/STT fails, photo upload fallback (`<= 2 MB`) when camera is blocked, and per-IP rate limiting + MIME/magic-byte image validation on the backend.
- **Verification:** `109` passing `node:test` unit tests (`npm test`), clean TypeScript check (`npm run lint`), clean production Vite build (`npm run build`), and Chromium end-to-end verification in Demo Mode and keyless boot.

---

## Why this exists

Most accessibility apps for blind and low-vision users are designed for sighted interaction. In India, they often fall short in four ways:

| Gap | What it looks like in practice |
| :-- | :-- |
| **Menu-heavy, reactive UX** | Users have to locate buttons and trigger scans instead of receiving eyes-free, proactive alerts. |
| **Visual amnesia** | Describing only the current frame means doors, stairs, or personal items disappear as soon as the camera pans away. |
| **Printed label friction** | Checking currency denominations or medicine expiry dates requires steady framing, legible lighting, and clear verification—not noisy hallucinations. |
| **Weak Indian-language voice** | Hindi, Marathi, Indian English, and code-mixed speech (*"मेरे सामने table पर क्या है?"* or *"expiry kab hai?"*) break generic voice stacks. |

Drishti (दृष्टि, *"vision"*) solves these on a single high-contrast screen where the whole screen acts as the control.

---

## What it does

- **Hazard-first scene guidance.** Stairs, drops, vehicles, wet floors, and obstacles are spoken first and trigger haptic vibration; routine narration follows.
- **"Read this" with guided framing.** Ask *"Read this"*, *"What note is this?"*, *"Expiry kab hai?"*, or *"वाचून दाखव"* to identify Indian currency notes, medicines (valid vs. expired), food labels, or bills. On-device sharpness and luminance checks guide framing (*"hold steady"*, *"move into better light"*) before capturing a high-res still.
- **Deterministic code validation.** Currency notes are restricted to valid Indian denominations (`10`, `20`, `50`, `100`, `200`, `500`, `2000`), expiry strings (`EXP 08/2026`, `08/26`, `AUG 2026`, etc.) are parsed and compared against the current device date in code, and low-confidence reads carry explicit confirmation prompts.
- **Short-term visual memory.** Ask *"Where did I see my keys?"* or *"पायऱ्या कुठे होत्या?"* and Drishti searches recent distinct keyframes with timestamps.
- **Trilingual, code-mixed voice with language lock.** English, Hindi, Marathi, and Hinglish questions are matched per turn so responses do not drift into another language.
- **True barge-in & Quiet mode.** Talk or tap at any time to stop TTS playback and cancel stale requests immediately via a monotonic `requestToken`. Double-tap anywhere to silence proactive narration while keeping Q&A active.

---

## Try it in 30 seconds

Open **<http://localhost:3000>** (with Docker or `npm run dev`), or jump directly into **<http://localhost:3000/?demo=1>** for an instant keyless walkthrough:

1. **Try Demo Mode (no keys or camera required):**
   - Tap **Try demo** on a keyless start screen (or open `/?demo=1`).
   - Tap any of the five sample cards (**₹500 Note**, **₹100 Note**, **Medicine Strip (Valid)**, **Medicine Strip (Expired)**, **Packaged Food Label**) to hear spoken output and read high-contrast captions.
   - Ask follow-up questions via the suggested chips (e.g., **Check expiry**) or the text box (e.g., *"What is the price?"*).
2. **Try Live Mode (camera + microphone):**
   - Allow Camera and Microphone on `http://localhost:3000` (or HTTPS). Add `?autostart=1` to skip the start screen.
   - Switch **EN / हिं / म** in the top-right header, test barge-in mid-sentence, say *"Read this"* in front of a medicine strip or note, or double-tap for **Quiet mode**.
3. **Upload a photo when camera isn't available:**
   - Use **Upload a photo** in Demo Mode or whenever live camera hardware is denied/unavailable to test printed-item reading with an image file (`JPEG`/`PNG`/`WebP`, up to 2 MB).

---

## Demo Mode & keyless boot

Drishti AI never pretends canned results are live AI, and never exposes or requires API keys to launch:

- **Auto-detection via `GET /api/health`:** Reports `{ status: "ok", hasGeminiKey, hasGnaniKey, demoMode }` with zero secrets.
- **Keyless behavior:** When `GEMINI_API_KEY` is missing, the client displays *"Live AI keys not set. Demo mode available."* with a **Try demo** entry point and disables the `450 ms` scene-polling loop so there are no error storms.
- **Explicit sample badge:** Demo sessions display a high-contrast **DEMO MODE: sample results** badge in English, Hindi, or Marathi.
- **Zero live AI calls in Demo Mode:** Running samples or follow-ups in Demo Mode makes **zero** requests to `/api/gemini/*` or `/api/gnani/*` and flows through the exact same `validateReadResult` (`parseExpiry`, denomination validation, confidence gating) + `formatReadSpeech` + `AudioPlayerService` pipeline.
- **Customizing demo photos:** Replace the placeholder SVGs referenced in `public/demo/manifest.json` (`note-500`, `note-100`, `medicine-valid`, `medicine-expired`, `food-label`) without touching application code. *(Note: Hindi and Marathi sample strings in `src/demo/demoMode.ts` carry `TODO` comments for native proofreading.)*

---

## How it works

```text
Browser (React 19 + Vite + Tailwind CSS v4)
 ├── AudioCaptureService  → AudioWorklet VAD, 400 ms pre-roll buffer, 16 kHz WAV, SpeechRecognition fallback
 ├── VisionTracker        → 32×24 thumbnail differ (450 ms) + VisualFrameMemory + still capture (~1280px)
 ├── GuidedCapture        → 96×72 grayscale assessFrame quality loop + 3 s throttled spoken guidance
 ├── AudioPlayerService   → Gnani MP3 playback, priority serial queue, window.speechSynthesis fallback
 ├── DemoMode             → public/demo/manifest.json + local validation/formatting (zero external AI calls)
 └── Assistant FSM        → IDLE → OBSERVING ↔ LISTENING → TRANSCRIBING → THINKING → SPEAKING / QUIET
        │
        ▼  /api/*  (Express locally / in Docker, serverless handlers in /api)
 ├── POST /api/gnani/stt        → Gnani Prisma v3.0   (code-mixed speech-to-text)
 ├── POST /api/gnani/tts        → Gnani Timbre v3.0   (Shivani voice, MP3)
 ├── POST /api/gemini/scene     → Gemini Vision       (proactive, hazard-first JSON narration)
 ├── POST /api/gemini/question  → Gemini Vision       (Q&A + frame memory + language lock)
 ├── POST /api/gemini/read      → Gemini Vision       (structured JSON extraction for printed items)
 ├── GET  /api/health           → Non-secret key & demo-mode boot status
 └── GET  /api/config           → Non-secret runtime diagnostics
```

API keys remain server-side when configured via environment variables (or optional manual headers on self-hosted/preview diagnostics). Logs and error responses sanitize secrets, transcripts, and image payloads.

### The assistant state machine

Every turn runs through a deterministic finite state machine (`src/state/machine.ts`):

| State | Meaning |
| :-- | :-- |
| `IDLE` | Waiting for the user to start or enter Demo Mode. |
| `OBSERVING` | Watching for meaningful scene changes (paused in keyless/demo mode). |
| `LISTENING` | Capturing voice input via VAD, tap, or browser `SpeechRecognition`. |
| `TRANSCRIBING` | Sending recorded audio to Gnani Prisma STT. |
| `THINKING` | Running Gemini Vision / `"Read this"` validation / Demo sample lookup. |
| `SPEAKING` | Playing Gnani TTS or `window.speechSynthesis` with live captions. |
| `QUIET` | Proactive narration silenced; Q&A and `"Read this"` remain available. |

---

## Engineering deep dive

| Problem | Solution | Where |
| :-- | :-- | :-- |
| **Blurry or dark shots waste vision calls during "Read this"** | Downscaled `96×72` grayscale Laplacian sharpness & luminance check (`assessFrame`) loops every `~300 ms` until stable (`~600 ms`), speaking at most 1 short cue per `3 s` (`<= 3` prompts / `~12 s`) and skipping simulated streams. | `src/vision/quality.ts` · `guidedCapture.ts` |
| **LLMs hallucinate rupee values & medicine expiry dates** | Model extracts structured fields only (`currency`, `medicine`, `food_label`, `bill`); deterministic TypeScript code validates denominations, parses dates via `parseExpiry`, compares against device date, and builds final spoken text. | `server/readResponse.ts` · `src/services/readFlow.ts` |
| **Gnani single-active-request limits & barge-in races** | Serial queues on client and server, priority preemption (hazards > Q&A > camera guidance), `450 ms` abort cooldown, and exponential backoff on `429`. | `src/services/gnani.ts` · `server/gnaniConcurrency.ts` |
| **Hands-free VAD clips the first syllable** | Custom `AudioWorklet` with a **400 ms circular pre-roll buffer**, adaptive noise floor, `16 kHz` PCM WAV encoding, and non-fatal fallback if mic permission is denied. | `src/audio/capture.ts` · `vad.ts` · `wav.ts` |
| **TTS hears itself & numbers sound robotic** | Post-playback echo suppression + overlap echo detector; trilingual normalizer converts digits/decimals into natural words (English, Hindi *दशमलव*, Marathi *दशांश*). | `src/services/sanitize.ts` · `src/audio/player.ts` |
| **No keys, offline, or hardware denied breaks first-run demos** | Unified fallback layer covers missing keys, `15 s` Gemini timeouts / `429`, Gnani errors, mic denial, camera block (`upload photo`), and `offline` events. | `src/services/resilience.ts` · `src/demo/demoMode.ts` |
| **Server abuse & malformed uploads** | Per-IP `RateLimiter` (`429` + `Retry-After`), `~2 MB` payload limit (`413`), strict MIME (`jpeg`/`png`/`webp`) + base64 + magic-byte validation (`400`), and secret redaction. | `server/security.ts` · `server/app.ts` |

---

## Tech stack

| Layer | Tools |
| :-- | :-- |
| **Frontend** | React 19, Vite, Tailwind CSS v4, Motion, Lucide |
| **Voice** | Gnani Prisma v3.0 (STT), Gnani Timbre v3.0 / Shivani (TTS), Web Audio `AudioWorklet`, Web `speechSynthesis` & `SpeechRecognition` fallbacks |
| **Vision & reasoning** | Google Gemini (`@google/genai`) with hedged two-model fallback (`gemini-3.1-flash-lite`, `gemini-4-hydrogen`) + on-device quality analysis |
| **Backend** | Express (`server.ts` / `server/app.ts`) + serverless route handlers (`/api/*`) |
| **Containers & QA** | Docker (`node:22-slim`), Docker Compose, TypeScript, `node:test` via `tsx` |

---

## Run it locally

### Option 1: Docker Compose (one command, no `.env` required)

```bash
docker compose up --build
```

Open **<http://localhost:3000>** in your browser (or **<http://localhost:3000/?demo=1>** to jump directly into Demo Mode).

- No `.env` file or API keys are needed to boot and demo the full reading workflow.
- Camera and microphone access require a secure context (`http://localhost:3000` or HTTPS — do not use `http://0.0.0.0:3000` in the browser bar).
- Container healthcheck polls `GET /api/health` automatically on port `3000`.

### Option 2: Node.js (local development)

**Prerequisites:** Node.js 20+ (22 recommended). API keys are optional.

```bash
npm install --legacy-peer-deps
# Optional: copy .env.example to .env and add your keys
npm run dev
```

Open **<http://localhost:3000>** (add `?demo=1` for Demo Mode or `?autostart=1` to skip the start screen).

### Environment variables

| Variable | Required | Default / Purpose |
| :-- | :-- | :-- |
| `GEMINI_API_KEY` | Optional | Live scene narration, hazard warnings, visual Q&A, and `/api/gemini/read`. Omit for keyless Demo Mode. |
| `GNANI_API_KEY` | Optional | Gnani Prisma STT and Shivani TTS (`X-API-Key-ID`). Falls back to browser `speechSynthesis` / `SpeechRecognition` if unset. |
| `RATE_LIMIT_PER_MIN` | Optional | Per-IP request limit per minute for `/api/*` endpoints (default `30`). |
| `PORT` | Optional | Server port (default `3000`). |

### Scripts

```bash
npm run dev     # Express + Vite dev server on port 3000
npm test        # 109 unit tests (src/**/*.test.ts, server/**/*.test.ts)
npm run lint    # tsc --noEmit
npm run build   # Production Vite build to dist/
npm start       # Production Express server (dist/ + /api/*)
```

---

## Project structure

```text
├── api/                    # Serverless handlers (health, config, gemini/*, gnani/*)
├── public/demo/            # Demo Mode manifest.json + 5 labelled sample SVG assets
├── server/
│   ├── app.ts              # Express app, routes, and Gnani / Gemini proxy handlers
│   ├── security.ts         # Per-IP rate limiter, 2 MB & magic-byte image checks, log sanitization
│   ├── readResponse.ts     # /api/gemini/read schema prompt, defensive JSON parsing, expiry/currency rules
│   ├── geminiFallback.ts   # Hedged and sequential Gemini fallback with abort signals
│   ├── gnaniConcurrency.ts # Server-side serial queue and interrupt cooldown
│   ├── language.ts         # Per-turn language resolution and switch detection
│   └── configStatus.ts     # Environment and header key diagnostics
├── src/
│   ├── audio/              # AudioWorklet VAD, WAV encoder, player, Web speechSynthesis fallback
│   ├── components/         # Orb visualizer, ConfigDiagnostics, ManualApiKeysBox
│   ├── demo/               # Demo Mode manifest loader, follow-up QA matcher, sample runners
│   ├── services/           # Gemini/Gnani clients, readFlow, resilience notices, TTS sanitizer
│   ├── state/              # Finite state machine and language detector
│   ├── vision/             # Differ, VisualFrameMemory, still capture, quality check, guidedCapture, camera
│   └── App.tsx             # Single-screen, voice-first UI with Demo & fallback flows
├── Dockerfile              # Multi-step node:22-slim image with /api/health HEALTHCHECK
├── docker-compose.yml      # Single-command service setup on port 3000 (no .env required)
├── PITCH.md                # One-page solution pitch
└── .env.example            # Optional environment variable template
```

---

## Roadmap

- Native proofreading of Hindi and Marathi demo copy and additional regional languages via Gnani
- Replace placeholder SVGs in `public/demo/` with real captured sample photos
- On-device lightweight hazard detection for ultra-low-connectivity environments
- Field testing sessions with blind and low-vision users to refine pacing, phrasing, and verbosity

---

## Credits

Built by **[Kshitij Patil](https://github.com/Kshitijpatil50)** and Khushi Kumari.

Voice by **Gnani.ai** (Prisma v3.0 and Timbre v3.0). Vision and reasoning by **Google Gemini**.

## License

Licensed under the Apache License, Version 2.0.
