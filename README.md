# The Wong Workout

Grade your workout form in the browser, then get coached by Claude.

Upload a short video of one of **102 exercises**: strength lifts, bodyweight moves, conditioning, three Hyrox stations, Pilates mat work and timed holds such as planks and wall sits. The Wong Workout tracks your body frame by frame on your own device, counts reps (or times the hold), measures joint angles and tempo, scores your form against a set of checks, and plays your video back with a skeleton overlay. Press **Coach me**, and Claude turns the numbers into cues and drills for your weakest points.

**Privacy:** the video never leaves your device. Only a compact, numbers-only summary (rep scores, failed check ids, angles, timings) is sent to Claude, and only when you ask. The page loads nothing from third parties: the pose model, its runtime and the fonts are all served from this site.

## How it works

```
video ──► MediaPipe Pose (in browser) ──► 33 landmarks / frame
                                             │
                               analyze.js: angles → reps or hold → checks → score
                                             │
                    overlay + rep list ◄─────┤
                                             ▼
                 numbers-only payload ──► /api/coach ──► Claude ──► cues & drills
```

| Path | What it does |
|---|---|
| `public/js/catalogue.js` | The exercise catalogue, by body area and group: name, movement pattern, filming hint, aliases and threshold overrides. Add an exercise here. |
| `public/js/patterns/` | Movement patterns (squat, hinge, row, plank…): which angle to track, rep-counting thresholds or hold position, and the form checks (with weights and cues). `shared.js` documents what a pattern is made of. |
| `public/js/measures.js`, `checks.js` | What can be measured on a tracked body, and the check factories every pattern shares. |
| `public/js/exercises.js` | Combines each catalogue entry with its pattern; `getExercise(id)`. |
| `public/js/menu.js` | For the exercise picker: the `MENU` tree, `listExercises()` and `searchExercises(query)`. |
| `public/js/analyze.js` | Pure analysis: side and facing detection, smoothing, rep detection (hysteresis), tempo, distance scaling, per-rep grading. A check that can't be seen in the video (e.g. the chin on a pull-up filmed from behind with the head hidden) is reported as "not measured" and costs no points. |
| `public/js/holds.js` | Timed holds: when the hold started and broke, form quality as a share of held time, and fatigue drift. |
| `public/js/coach-contract.js` | Shared by browser and server: the payload sent to Claude, strict validation, the prompt, and validation of Claude's reply. |
| `public/js/pose.js` | Tracks a clip: shares and starts the detector, reads frames and collects the pose in each. |
| `public/js/detector.js` | MediaPipe Pose Landmarker wrapper (GPU with CPU fallback). |
| `public/js/pose-worker.js`, `worker-detector.js` | Run the detector in a background worker, so the clip plays on while it is tracked. If a browser can't, the detector runs on the page. |
| `public/js/model-download.js` | Model download with progress and a SHA-256 check. |
| `public/js/models.js` | The pose models (source URL, SHA-256, size) and the part files each is stored as. A model over 20 MiB is split into parts so no file exceeds Cloudflare's 25 MiB static-file limit; `pose.js` downloads and joins them. |
| `public/js/frames.js` | Reads a clip's frames for tracking by playing it through once, in small copies; falls back to seeking. |
| `public/js/video.js` | `<video>` helpers: loading, reading the duration (including WebM files that report none), cancellable seeking with a timeout. |
| `public/js/app.js` | Wires the page together: setup, grading, playback, coaching and saving. |
| `public/js/picker.js`, `exercise-choice.js` | The exercise picker dialog, and the pure logic behind it (recent list, row text, search view). |
| `public/js/report.js`, `results.js` | What the results panel says for reps and for holds (pure), and putting it on the page. `wording.js` has the other words that differ between the two. |
| `public/js/muscle-map.js`, `muscle-data.js`, `muscle-paths.js` | The muscle map on the results screen: drawing it, which muscles each exercise works (MoveKit data, CC BY 4.0), and the shapes (MIT). Loaded once there are results. |
| `public/js/dom.js`, `prefs.js`, `units.js` | Small helpers: DOM, the setup remembered in this browser, height and time formats. |
| `public/js/overlay.js`, `recorder.js` | Skeleton/HUD drawing and "Save video" (MediaRecorder). |
| `public/js/theme-boot.js`, `theme.js` | System/Light/Dark choice: the first applies a saved choice before first paint, the second runs the switch. All colours are tokens at the top of `public/styles.css`. |
| `public/js/platform.js` | The app's only I/O seam: calls the coach API (same-origin, or a configured URL for mobile builds) and saves files. |
| `server/coach-handler.js` | Validates input, calls the Claude API (`claude-opus-5-5`, structured JSON output, server-side refusal fallback on models that support it), and validates the reply. |
| `server/http-shared.js` | The platform-neutral `/api/coach` logic shared by every host: security headers, body-size limit, CORS, client-address keys, status codes and error bodies. |
| `server/server.js`, `server/http.js` | Zero-dependency static server + API endpoint with a CSP, body-size limit, a per-client rate limit, a global one and a daily budget. |
| `server/rate-limit.js` | The rate limiter (per client, global, and the daily budget of Claude calls) and its settings, shared by every host. |
| `cloudflare/index.js`, `cloudflare/worker.js`, `wrangler.jsonc` | The Cloudflare Worker: serves `public/` as static assets and handles `/api/coach`. |
| `cloudflare/rate-limiter-object.js` | The Durable Object that counts coach requests for the whole Worker, and stores the day's count of Claude calls. |
| `public/_headers` | Security and cache headers for static files on Cloudflare (the same as the Node server and `vercel.json`; a test keeps them in step). |
| `api/coach.js`, `vercel.json` | The same endpoint as a Vercel serverless function, and Vercel's build and headers. |
| `scripts/vendor.mjs` | Copies the MediaPipe runtime and the Archivo fonts from `node_modules`, downloads the pinned pose models (SHA-256 verified) into `public/vendor/` as the parts `models.js` lists, and fails if any file in `public/` is over 25 MiB. |

## Exercises

| Area | Groups |
|---|---|
| Upper body | Push, Pull, Arms, Shoulders, Holds |
| Lower body | Squat & lunge, Hinge, glutes & hamstrings, Calves, Holds |
| Core | Floor, Hanging, Holds |
| Full body | Conditioning, Hyrox |
| Pilates | Core & flexion, Hips & legs, Back extension, Holds |

`public/js/catalogue.js` is the full list. An exercise is a short entry that names a **movement pattern** and overrides only what differs, so 102 exercises share 48 patterns. To add one:

```js
{ id: 'frontsquat', name: 'Front squat', pattern: 'squat', options: { lean: 40 },
  equipment: 'barbell', aliases: ['barbell front squat'], setup: SQUAT_SIDE },
```

Also add its muscles to `public/js/muscle-data.js`, or its id to `NO_MUSCLE_DATA` there. The tests pick the exercise up: they check the definition, count three synthetic reps (or time a synthetic hold) and send it through the coach contract. If its range of motion differs from its pattern's, add the range to `test/helpers/patterns.js`. A new kind of movement needs a new pattern, built from the shared checks, and one synthetic fault per check.

- **Maturity.** The original four (bicep curl, squat, push-up, pull-up) are marked `calibrated`; everything else is `beta`: its thresholds are reasoned from biomechanics, not tuned on footage. The coach is told, so that it words borderline results carefully. (The original four have only been tuned on synthetic poses so far too; see `docs/PLAN.md`.)
- **View.** Side-view exercises are graded on the body side that is easiest to see; the sandbag lunge and burpee broad jump also look at the far leg. Front-view exercises need both sides visible and can compare them.
- **Alternating moves** (mountain climber, high knees, single leg stretch, scissors, dead bug, bird dog) count one rep per full left-right cycle, on the leg nearest the camera.
- **Hyrox stations** (wall ball, sandbag lunge, burpee broad jump) are graded against the race's movement rules (singles rulebook, 2025/26) as far as a camera can tell. The pose model tracks the body, not the ball, the bag or the floor, so an entry can say what is `notJudged`: it is shown with the filming tip and under the form checks, and the coach is told. Every sandbag lunge is one rep, whichever leg leads.
- **Timed holds** (`mode: 'hold'`) have a position to be in rather than reps. Time counts once the position has been kept for a second, and a hold breaks after half a second out of it. The position is looser than the form checks, so a sagging plank is still held time, but loses points.

### Result of a timed hold

`analyzeSession` returns the same outer shape as for reps, with `holds` in place of `reps`, and `summary.kind` is `'hold'` (rep summaries have no `kind`; `getExercise(id).mode` also tells them apart):

```js
{
  exerciseId, side, facing, cmPerPx, coverage, durationSec, warnings,
  holds: [{ index, startT, endT, durationSec, score }],
  summary: {
    kind: 'hold',
    score,                                   // 0–100, null when no hold was found
    holdCount, totalHoldSec, longestHoldSec,
    breakCount, breaks: [{ startT, endT, durationSec }],
    checks: [{ id, label, cue, weight, unit,
               status,                       // 'pass' (80%+ of the time) | 'fail' | 'unmeasured'
               heldPct,                      // share of held time in tolerance, null when unmeasured
               average }],                   // the measurement's average, null when unmeasured
    drift: { firstThirdScore, lastThirdScore, change,
             checks: [{ id, firstThirdPct, lastThirdPct }] },   // null when held for under 6 s
    topFix,                                  // the failed check that cost the most, or null
  },
  timeline: [{ t, angle, holding, heldSec }],
}
```

### What is left out, and why

One camera sees angles in one plane, and the pose model has no spine, hand or pelvis detail. Left out because their key fault can't be seen that way: twisting moves (Russian twist, bicycle crunch, criss-cross, saw), moves toward or away from the camera (side kick, clam, leg circles, side lunge), moves about spinal shape (rolling like a ball, spine stretch), very small or fast ones (shrug, swimming), and the L-sit, which looks the same as sitting on the floor.

## Run it locally

Requires Node.js 20+.

```bash
npm install            # also runs `npm run vendor` (puts ~55 MB of pose models, runtime and fonts in public/vendor/)
                       # and installs Wrangler (Cloudflare's CLI, a dev dependency)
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
| `COACH_GLOBAL_LIMIT_PER_MIN` | `20` | Claude calls per minute across all clients: per server instance on Node and Vercel, in total on Cloudflare. |
| `COACH_DAILY_LIMIT` | `1000` | Claude calls per UTC day across all clients, which bounds daily spend. Stored on Cloudflare; on Node and Vercel it is counted in memory, per server instance, and starts again when that restarts. |
| `PORT` / `HOST` | `3000` / `127.0.0.1` | Where the local server listens. |
| `TRUST_PROXY` | unset | Set to `1` only behind a reverse proxy that appends the client address to `X-Forwarded-For` (the last entry is used). |
| `ALLOWED_ORIGINS` | unset | Comma-separated origins allowed to call `/api/coach` cross-origin, e.g. a future mobile app (`capacitor://localhost,https://localhost`). Leave unset for the website. |

On Cloudflare, `ANTHROPIC_API_KEY`, `COACH_MODEL`, `COACH_EFFORT`, `ALLOWED_ORIGINS` and the three limits work the same way; `PORT`, `HOST` and `TRUST_PROXY` do not apply.

## Deploy to Cloudflare (free, recommended)

The app runs as one Cloudflare Worker on the free Workers plan: the Worker answers `/api/coach` and serves everything in `public/` as static assets. Everything is configured in `wrangler.jsonc`, so there is nothing to set up besides the API key.

### From the dashboard (deploys on every push)

1. Sign up or log in at [dash.cloudflare.com](https://dash.cloudflare.com).
2. Go to **Workers & Pages** → **Create application** → **GitHub** (authorise Cloudflare's GitHub app for this repository if asked), then select this repository.
3. Configure the project:
   - **Project / Worker name:** `the-wong-workout` (it must match `name` in `wrangler.jsonc`, or the build fails).
   - **Build command:** `npm run vendor`
   - **Deploy command:** `npx wrangler deploy` (the default)
   - **Root directory:** leave empty (the repository root).

   Cloudflare installs the dependencies before the build command, and that install already runs `npm run vendor`; running it again as the build command is quick (everything is cached) and makes sure the pose models are in `public/vendor/` before deploying.
4. Select **Save and Deploy**. When it finishes, the app is live at `https://the-wong-workout.<your-subdomain>.workers.dev`. Grading works now; coaching needs the key:
5. Open the Worker → **Settings** → **Variables and Secrets** → **Add**. Choose type **Secret** (not Text), name `ANTHROPIC_API_KEY`, paste your key from [console.anthropic.com](https://console.anthropic.com), and select **Deploy**.
6. Optional, same place: `COACH_MODEL`, `COACH_EFFORT`, `ALLOWED_ORIGINS`, `COACH_RATE_LIMIT_PER_MIN`, `COACH_GLOBAL_LIMIT_PER_MIN` and `COACH_DAILY_LIMIT` (type Text is fine; they are not secret). `wrangler.jsonc` sets `keep_vars`, so later deploys keep them.
7. Set a monthly spend limit on your Anthropic account.

Every push to the production branch now builds and deploys. Do not put the key in `wrangler.jsonc`, `.env` or a build variable: build variables are visible to the build, not to the running Worker.

### From your computer (CLI)

Wrangler is a dev dependency, so after `npm install` (Node.js 22.12+ for Wrangler):

```bash
npx wrangler login                          # opens the browser once
npx wrangler deploy                         # uploads the Worker and public/
npx wrangler secret put ANTHROPIC_API_KEY   # paste the key when asked
```

`npx wrangler dev` runs the same Worker locally at http://127.0.0.1:8787 (put `ANTHROPIC_API_KEY=...` in a `.dev.vars` file, which git ignores, to try coaching). `npx wrangler deploy --dry-run` checks the bundle without an account.

### Limits on Cloudflare

- A Durable Object protects your Claude budget, counting in one place for all Cloudflare locations: 10 coach requests per minute per client (per IPv4 address, or per IPv6 /64, from `CF-Connecting-IP`), and 20 Claude calls per minute and 1,000 per UTC day in total. See [Security](#security) for how they work and what they do not cover.
- Deploy the Durable Object with `npx wrangler deploy`; `wrangler versions upload` (which Workers Builds uses for non-production branches by default) cannot apply its migration, so a preview build may fail until the production branch has been deployed once.
- Free plan limits (checked in December 2026 against Cloudflare's docs; check [Workers limits](https://developers.cloudflare.com/workers/platform/limits/) and [pricing](https://developers.cloudflare.com/workers/platform/pricing/) for current values): 100,000 Worker requests a day (requests for static files are free and unlimited, and only `/api/coach` and requests for missing files run the Worker), 10 ms CPU time per request (the coach call mostly waits on Claude, which does not count as CPU time), 50 outbound requests per request, 20,000 static files of up to 25 MiB each, and for Workers Builds 3,000 build minutes a month with a 20-minute timeout. The rate limiter also uses the free [Durable Objects allowance](https://developers.cloudflare.com/durable-objects/platform/pricing/): 100,000 requests and 13,000 GB-s a day; the single object cannot exceed the GB-s even if it runs all day.

## Deploy to Vercel

1. Import the repository in Vercel (framework preset: **Other**).
2. Add `ANTHROPIC_API_KEY` under **Settings → Environment Variables**.
3. Deploy. `vercel.json` runs `npm run vendor`, serves `public/`, sets the same security headers as the Node server, and `api/coach.js` handles coaching.

The built-in limits, daily budget included, are per serverless instance, so they do not bound total spend on Vercel. It is not recommended for a public deployment unless you add a shared limiter (for example your platform's firewall or rate-limiting rules). Always set a spending limit on your Anthropic account.

## Security

Every limit protects the Claude budget behind the one public endpoint, `/api/coach`:

- Requests with the wrong content type or a declared size over 16 KB are refused before anything is counted. Every other request counts against its own client. Only a request whose data is valid takes one of the Claude calls all clients share (per minute and per day), so junk requests cannot use those up. An admitted call counts even if Claude then fails.
- If the limiter is unavailable, coaching answers 503 rather than running without limits.
- The browser checks the pose model's SHA-256 before using it (on HTTPS and localhost; browsers offer no hashing on plain HTTP).

What remains, by design:

- **Bursts at a window's edge.** Limits use fixed windows, so a burst either side of a minute's end can briefly reach twice the per-minute limits. The per-minute counts are in memory and restart when you deploy or Cloudflare restarts the object; the day's count is stored and does not.
- **Floods.** Someone sending enough requests can use up the free plan's daily Worker or Durable Object allowance. That fails closed: coaching is off until the allowance resets, while the site and grading keep working. To prevent it, put the Worker on a custom domain with a Cloudflare rate-limiting rule for `/api/coach`. Many addresses sending valid data can likewise use up the day's Claude calls.
- **Vercel.** Limits there are per instance, so do not use it for a public deployment without a shared limiter.
- **Dashboard variables win.** `keep_vars` means a limit set in the Cloudflare dashboard overrides the default in this repository, and keeps doing so when a later version changes that default.
- **The hard cap** is the monthly spend limit on your Anthropic account. Set one.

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

The suite drives the analysis with synthetic pose data (clean reps, partial range and partial lockout, two-way torso swing, elbow drift, fast lowering, setup and racking around the set, mirrored videos, shallow squats, forward lean, sagging/piked push-ups, uneven pull-ups, pull-ups from behind, tracking dropouts and glitches; for every exercise a clean set or hold, and for every pattern one fault per check) and covers payload/response validation, the Claude handler (with a fake client, so no key or network is needed), video seeking and cancellation (with a fake video element), static-file path safety, rate limiting and HTTP error handling on Node and in the Cloudflare Worker (with a fake Durable Object namespace), the split pose model and its download progress, and that the Node server, `vercel.json`, `public/_headers` and `wrangler.jsonc` stay in step. CI runs it on every push and pull request (`.github/workflows/test.yml`).

## Accuracy notes

- Angles are measured in the camera plane by a single camera, so film from the angle the exercise asks for, with the phone still.
- Beta thresholds haven't been tried on real footage. The least certain are those with a small range of motion (calf raise, crunch, swan, glute bridge, hip abduction).
- Machines, benches, racks and plates can hide joints. A check whose joints are hidden is reported as "not measured"; if the counted joint is hidden, reps can be missed.
- Lying positions are harder for the pose model than standing ones. Very fast moves are blurred by smoothing: use the best-quality model for them.
- Facing left or right makes no difference.
- Distances and speeds are scaled from your height using standard body proportions, about ±10%.
- Scores are a consistency tool, not a medical assessment. Not medical advice; stop if anything hurts.

## Credits

Pose tracking by [MediaPipe](https://developers.google.com/mediapipe) (Apache 2.0). Archivo font by the Archivo Project Authors (SIL Open Font License 1.1), via [Fontsource](https://fontsource.org). Coaching by [Claude](https://www.anthropic.com/claude). Muscle data and drawing by [MoveKit](https://movekit.com) (CC BY 4.0 and MIT). See `THIRD_PARTY_NOTICES.md`.
