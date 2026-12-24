// Framework-agnostic handler for POST /api/coach: validate → admit → ask Claude → validate reply.
// The Anthropic client is injected so tests can run without network or keys.

import Anthropic from '@anthropic-ai/sdk';
import {
  COACH_SYSTEM_PROMPT,
  COACHING_SCHEMA,
  CoachInputError,
  buildCoachPrompt,
  hasWork,
  parseJsonReply,
  validateCoachPayload,
  validateCoaching,
} from '../public/js/coach-contract.js';

export const DEFAULT_MODEL = 'claude-opus-5-5';
export const DEFAULT_EFFORT = 'low';
const EFFORTS = new Set(['low', 'medium', 'high', 'xhigh', 'max']);
// Thinking is always on for claude-opus-5-5 and counts against max_tokens.
const MAX_TOKENS = 16000;
/** Models that accept server-side refusal fallbacks (`fallbacks: 'default'`). */
export const FALLBACK_MODELS = new Set(['claude-opus-5-5', 'claude-opus-5', 'claude-sonnet-5-5', 'claude-fable-5-1', 'claude-fable-5-2']);

/**
 * The Anthropic client for every host. The SDK's defaults (two retries, a ten-minute
 * timeout) would let one admitted request make more calls, and wait far longer, than is useful.
 */
export const createAnthropicClient = (options) => new Anthropic({ maxRetries: 1, timeout: 60_000, ...options });

const reply = (status, body) => ({ status, body });

/**
 * Returns `handleCoach(body, admit) -> {status, body}`. `admit` is awaited once the
 * body is known to be valid, just before Claude is called; it throws to stop the
 * request (the route uses it to take a slot of the global limits).
 */
export function createCoachHandler({
  client,
  model = process.env.COACH_MODEL || DEFAULT_MODEL,
  effort = process.env.COACH_EFFORT || DEFAULT_EFFORT,
  logger = console,
} = {}) {
  if (!EFFORTS.has(effort)) throw new Error(`Invalid COACH_EFFORT: ${effort}`);
  // If a safety classifier declines, let the API retry on its recommended fallback model.
  const fallback = FALLBACK_MODELS.has(model) ? { betas: ['server-side-fallback-2026-07-01'], fallbacks: 'default' } : {};
  // Created on first use so the server can start (and serve the app) before a key is set.
  let api = client;

  return async function handleCoach(body, admit = async () => {}) {
    let payload;
    try {
      payload = validateCoachPayload(body);
    } catch (err) {
      if (err instanceof CoachInputError) return reply(400, { error: 'Invalid analysis data.' });
      throw err;
    }
    if (!hasWork(payload)) return reply(400, { error: 'Nothing to coach yet: no reps or holds were found.' });
    await admit();

    let response;
    try {
      api ??= createAnthropicClient();
      response = await api.beta.messages.create({
        model,
        max_tokens: MAX_TOKENS,
        ...fallback,
        output_config: { effort, format: { type: 'json_schema', schema: COACHING_SCHEMA } },
        system: COACH_SYSTEM_PROMPT,
        messages: [{ role: 'user', content: buildCoachPrompt(payload) }],
      });
    } catch (err) {
      return apiErrorReply(err, logger);
    }

    if (response.stop_reason === 'refusal' || response.stop_reason === 'max_tokens') {
      logger.warn?.(`coach: unusable stop_reason ${response.stop_reason}`);
      return reply(502, { error: 'The coach could not answer this time. Please try again.' });
    }
    const textBlock = response.content.find((b) => b.type === 'text');
    try {
      return reply(200, { coaching: validateCoaching(parseJsonReply(textBlock?.text ?? '')) });
    } catch (err) {
      logger.warn?.(`coach: bad reply format: ${err.message}`);
      return reply(502, { error: 'The coach replied in an unexpected format. Please try again.' });
    }
  };
}

function apiErrorReply(err, logger) {
  // Log details server-side only; never echo upstream errors to the browser.
  if (err instanceof Anthropic.RateLimitError) {
    return reply(429, { error: 'The coach is busy. Please try again in a minute.' });
  }
  if (err instanceof Anthropic.AuthenticationError || err instanceof Anthropic.PermissionDeniedError) {
    logger.error?.('coach: Anthropic credentials rejected; check ANTHROPIC_API_KEY');
    return reply(500, { error: 'The coach is not configured on this server.' });
  }
  if (err instanceof Anthropic.APIError) {
    logger.error?.(`coach: Anthropic API error ${err.status ?? ''}`);
    return reply(502, { error: 'The coach is unavailable right now. Please try again.' });
  }
  if (err instanceof Anthropic.AnthropicError) {
    // Client-side SDK errors (not from the API), e.g. no credentials configured.
    logger.error?.(`coach: Anthropic client error: ${err.message}`);
    return reply(500, { error: 'The coach is not configured on this server.' });
  }
  logger.error?.(`coach: unexpected error: ${err?.message}`);
  return reply(500, { error: 'Something went wrong.' });
}
