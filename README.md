# The Wong Workout

Grade every rep of your workout in the browser, then get coaching from Claude.

Upload a short video of a **bicep curl, squat, push-up or pull-up**. The Wong Workout tracks your body frame by frame on your own device, counts reps, measures joint angles and tempo, scores every rep against a set of form checks, and plays your video back with a skeleton overlay. Press **Coach me**, and Claude turns the numbers into cues and drills for your weakest points.

**Privacy:** the video never leaves your device. Only a compact, numbers-only summary (rep scores, failed check ids, angles, timings) is sent to Claude, and only when you ask. The page loads nothing from third parties: the pose model, its runtime and the fonts are all served from this site.

## How it works

```
video ──► MediaPipe Pose (in browser) ──► 33 landmarks / frame
                                             │
                               analyze.js: angles → reps → checks → score
                                             │
                    overlay + rep list ◄─────┤
                                             ▼
                 numbers-only payload ──► /api/coach ──► Claude ──► cues & drills
```

| Path | What it does |
|---|---|
| `public/js/exercises.js` | Exercise definitions: which angle to track, rep-counting thresholds, and the form checks (with weights and cues). Add an exercise here. |
| `public/js/analyze.js` | Pure analysis: side and facing detection, smoothing, rep detection (hysteresis), tempo, distance scaling, per-rep grading. A check that can't be seen in the video (e.g. the chin on a pull-up filmed from behind with the head hidden) is reported as "not measured" and costs no points. |
| `public/js/coach-contract.js` | Shared by browser and server: the payload sent to Claude, strict validation, the prompt, and validation of Claude's reply. |
| `public/js/pose.js` | MediaPipe Pose Landmarker wrapper (GPU with CPU fallback); model download with progress. |
| `public/js/video.js` | `<video>` helpers: loading, reading the duration (including WebM files that report none), cancellable seeking with a timeout. |
| `public/js/overlay.js`, `recorder.js` | Skeleton/HUD drawing and "Save graded video" (MediaRecorder). |
| `public/js/platform.js` | The app's only I/O seam: calls the coach API (same-origin, or a configured URL for mobile builds) and saves files. |
| `server/coach-handler.js` | Validates input, calls the Claude API (`claude-opus-5-5`, structured JSON output, server-side refusal fallback on models that support it), and validates the reply. |
| `server/server.js`, `server/http.js` | Zero-dependency static server + API endpoint with a CSP, body-size limit, a per-client rate limit and a global one. |
| `api/coach.js` | The same endpoint as a Vercel serverless function. |
| `scripts/vendor.mjs` | Copies the MediaPipe runtime and the Archivo fonts from `node_modules` and downloads the pinned pose models (SHA-256 verified) into `public/vendor/`. |

## Run it locally

Requires Node.js 20+.

```bash
npm install            # also runs `npm run vendor` (puts ~55 MB of pose models, runtime and fonts in public/vendor/)
export ANTHROPIC_API_KEY=sk-ant-...   # from https://console.anthropic.com
npm start              # http://127.0.0.1:3000
```

Grading works without a key; only the **Coach me** button needs one.

### Configuration

| Variable | Default | Purpose |
|---|---|---|
| `ANTHROPIC_API_KEY` | required for coaching | Claude API key. Keep it server-side only. |
| `COACH_MODEL` | `claude-opus-5-5` | Model used for coaching. |
| `COACH_EFFORT` | `low` | `low`, `medium`, `high`, `xhigh` or `max`. |
| `COACH_RATE_LIMIT_PER_MIN` | `10` | Coach requests per minute per client (per IPv4 address, or per IPv6 /64). |
| `COACH_GLOBAL_LIMIT_PER_MIN` | `60` | Coach requests per minute across all clients, per server instance. Bounds Claude spend. |
| `PORT` / `HOST` | `3000` / `127.0.0.1` | Where the local server listens. |
| `TRUST_PROXY` | unset | Set to `1` only behind a reverse proxy that appends the client address to `X-Forwarded-For` (the last entry is used). |
| `ALLOWED_ORIGINS` | unset | Comma-separated origins allowed to call `/api/coach` cross-origin, e.g. a future mobile app (`capacitor://localhost,https://localhost`). Leave unset for the website. |

## Deploy to Vercel

1. Import the repository in Vercel (framework preset: **Other**).
2. Add `ANTHROPIC_API_KEY` under **Settings → Environment Variables**.
3. Deploy. `vercel.json` runs `npm run vendor`, serves `public/`, sets the same security headers as the Node server, and `api/coach.js` handles coaching.

The built-in rate limits (per client and global) are per serverless instance. For a public deployment, also set a spending limit on your Anthropic account and consider your platform's firewall or rate-limiting rules.

## Install on a phone

The site ships a web app manifest and icons, so on iOS (Safari → Share → **Add to Home Screen**) or Android (Chrome → **Install app**) it opens full-screen like an app.

## Roadmap: iOS and Android apps

The code is laid out so the mobile apps can reuse almost everything:

1. **Wrap the web app with [Capacitor](https://capacitorjs.com/)** (recommended first step). `public/` becomes the app's web bundle, unchanged. In the app build, add `<meta name="coach-api" content="https://<your-deployment>/api/coach">` to `index.html` and set `ALLOWED_ORIGINS=capacitor://localhost,https://localhost` on the server. Swap the file picker/download in `public/js/platform.js` for Capacitor's Camera and Filesystem plugins.
2. **Keep the API key on the server.** Never ship `ANTHROPIC_API_KEY` inside an app binary; apps call the same `/api/coach`. Before a public launch, add user sign-in or app attestation in front of that endpoint so only your apps can spend your Claude credits.
3. **Go native only where needed.** If on-device tracking is too slow in the web view, MediaPipe has native iOS/Android Pose Landmarker SDKs that produce the same 33 landmarks, so `analyze.js`'s logic (or a port of it) and the coach contract carry over.

## Tests

```bash
npm test
```

The suite drives the analysis with synthetic pose data (clean reps, partial range and partial lockout, two-way torso swing, elbow drift, fast lowering, setup and racking around the set, mirrored videos, shallow squats, forward lean, sagging/piked push-ups, uneven pull-ups, pull-ups from behind, tracking dropouts and glitches) and covers payload/response validation, the Claude handler (with a fake client, so no key or network is needed), video seeking and cancellation (with a fake video element), static-file path safety, rate limiting and HTTP error handling. CI runs it on every push and pull request (`.github/workflows/test.yml`).

## Accuracy notes

- Angles are measured in the camera plane. Film from the side (front/back for pull-ups) with the phone still at hip height. Facing left or right makes no difference.
- Distances and speeds are scaled from your height using standard body proportions, about ±10%.
- Scores are a consistency tool, not a medical assessment. Not medical advice; stop if anything hurts.

## Credits

Pose tracking by [MediaPipe](https://developers.google.com/mediapipe) (Apache 2.0). Archivo and Archivo Black fonts by the Archivo Project Authors (SIL Open Font License 1.1), via [Fontsource](https://fontsource.org). Coaching by [Claude](https://www.anthropic.com/claude). See `THIRD_PARTY_NOTICES.md`.
