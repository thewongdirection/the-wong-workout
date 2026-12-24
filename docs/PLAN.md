# The Wong Workout: delivery plan

Target: a public web page first, iOS and Android apps later.
Repo: `thewongdirection/the-wong-workout` (currently empty).

## Where things stand

Steps 1–5 of phase 1 are done: the project lives in this repository, renamed to The Wong Workout.

- Browser app: MediaPipe pose tracking, rep counting, per-rep form checks and scores, and timed holds, for a catalogue of 99 exercises (87 counted in reps, 12 holds) in five areas including Pilates; skeleton overlay; "Save graded video". Fonts, pose model and runtime are self-hosted, so the page loads nothing from third parties.
- `/api/coach`: validates a numbers-only payload, calls Claude (`claude-opus-5-5`, structured JSON output), validates the reply. Runs as a Cloudflare Worker (default host), a Node server or a Vercel function, with a per-client and a global rate limit and a daily budget of Claude calls; the endpoint logic is shared (`server/http-shared.js`).
- Cloudflare hosting: `wrangler.jsonc` + `cloudflare/worker.js` (Worker with static assets, free plan); rate limits are counted by one Durable Object (`cloudflare/rate-limiter-object.js`); `public/_headers` carries the same headers as the other hosts. The 30 MB heavy pose model is stored as two parts (each under Cloudflare's 25 MiB file limit) and joined in the browser, the same on every host.
- Web app manifest and icons, CORS allowlist and configurable API URL (groundwork for mobile).
- The independent code and security review has been applied: every confirmed finding is fixed, each with a regression test.
- CI (GitHub Actions) runs `npm ci` and `npm test` on pushes and pull requests.
- Browser run-through passed against the local server: grading, export, reset during export, phone layout, coaching UI with a mocked reply, no third-party requests and no CSP violations.

Not yet done or verified:

- No real Claude call has been made (no API key in this environment).
- Nothing has been deployed to Cloudflare yet: checked locally with `wrangler dev` and `wrangler deploy --dry-run` only.
- Form thresholds are tuned on synthetic poses only, not on real workout footage. The catalogue marks the original four exercises `calibrated` and the rest `beta`; no exercise has been checked against real clips yet.
- The setup and results screens predate the catalogue: they still need the exercise menu (built on `public/js/menu.js`) and a results view for timed holds.
- Nothing is committed or pushed.

## Phase 1: ship the web page

Order matters; each step finishes before the next starts.

1. **Apply the code review.** Fix every confirmed finding. Add a regression test for each bug fixed. Re-run `npm test`.
2. **Move the project into the repo clone**, with `PLAN.md` as `docs/PLAN.md`. `node_modules/` and `public/vendor/` stay untracked.
3. **Rename the app to "The Wong Workout"** (page title, header, manifest, `package.json` name, README, localStorage key, export filename). Keep the code structure unchanged.
4. **Add CI**: a GitHub Actions workflow that runs `npm ci` and `npm test` on pushes and pull requests, with read-only permissions and actions pinned to a commit SHA.
5. **Pre-push gates**, all must pass:
   - `npm test`
   - browser run-through against the local server: grade a clip, export, coach (mocked), phone-size layout, no console errors under the CSP
   - secret and personal-data scan of every tracked file
   - `npm audit`
   - `git status` shows only intended files
6. **First push.** The repo is empty, so there is no base branch for a pull request: the initial commit goes straight to `main`. All later work goes on branches with draft pull requests.
7. **Deploy on Cloudflare** (owner's steps, about ten minutes; full steps in README "Deploy to Cloudflare"):
   - Workers & Pages → Create application → GitHub → this repo; Worker name `the-wong-workout`, build command `npm run vendor`, deploy command `npx wrangler deploy`.
   - Add `ANTHROPIC_API_KEY` as a **Secret** under the Worker's Settings → Variables and Secrets.
   - Set a monthly spend limit on the Anthropic account.
   - Vercel remains supported as an alternative (README "Deploy to Vercel").
8. **Smoke-test the live URL**: grade a real clip on a phone and a laptop, press "Coach me" (first real Claude call), save the video.

Exit: a public URL that grades a video and returns Claude coaching.

## Phase 2: harden before sharing widely

1. **Calibrate on real footage.** Collect 2–3 clips per exercise (good and deliberately bad form), starting with the original four, then one exercise per movement pattern. Adjust defaults in `public/js/patterns/` or one exercise's `options` in `public/js/catalogue.js`; add each clip's landmark trace as a test fixture; then change its `maturity` to `calibrated`.
2. **Protect the Claude budget.** Partly done on Cloudflare: one Durable Object counts coach requests (10/min per client) and Claude calls (20/min and 1,000/day overall) across all locations, and coaching is refused if it is unavailable. On Vercel and the Node server the limits remain per instance.
3. **Offline and repeat-visit speed.** A service worker that caches the app shell and the pose models (the 30 MB heavy model is two files).
4. **Privacy page.** State plainly what stays on the device and what is sent to Claude.
5. **More exercises**, if wanted: each is one entry in `catalogue.js` (README "Exercises"). Good next holds: reverse plank, flexed-arm hang, split-squat hold, single-leg bridge hold, superman.

## Phase 3: iOS and Android

1. **Wrap with Capacitor.** `public/` is the app bundle unchanged. Set `<meta name="coach-api">` to the deployed URL and `ALLOWED_ORIGINS` on the server.
2. **Native plumbing** behind `public/js/platform.js`: Camera plugin for recording and picking clips, Filesystem/Share for saving the graded video.
3. **Lock down the API.** Add App Attest (iOS) and Play Integrity (Android) checks, or user sign-in, in front of `/api/coach`. The API key never ships in the app.
4. **Performance check** on mid-range phones. If web-view tracking is too slow, switch tracking to MediaPipe's native Pose Landmarker SDKs; analysis and coaching stay as they are.
5. **Store release.** Needs an Apple Developer account (US$99 a year) and a Google Play account (US$25 once), a privacy policy URL, screenshots and a health disclaimer.

## Decisions taken by default (say if you want different)

| Decision | Default |
|---|---|
| App name | The Wong Workout |
| Hosting | Cloudflare Workers (free plan); Vercel and the Node server still work |
| Coaching model | `claude-opus-5-5` at low effort |
| Licence | MIT |
| Mobile approach | Capacitor wrapper first, native tracking only if needed |
