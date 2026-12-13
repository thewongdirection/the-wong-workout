// Vercel serverless function: POST /api/coach.
// Set ANTHROPIC_API_KEY in the Vercel project's environment variables.
// Vercel's edge sets X-Forwarded-For, so it is trusted here (clientKey uses its last entry).

import { createCoachEndpoint } from '../server/http.js';

const coachEndpoint = createCoachEndpoint({ trustProxy: true });

export default function handler(req, res) {
  return coachEndpoint(req, res);
}
