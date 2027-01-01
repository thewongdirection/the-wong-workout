// Every movement pattern by name, as catalogue.js refers to them.

import * as conditioning from './conditioning.js';
import * as core from './core.js';
import * as holds from './holds.js';
import * as hyrox from './hyrox.js';
import * as lower from './lower.js';
import * as upper from './upper.js';

/** Of a module's exports, the patterns (modules also export pieces that other patterns reuse). */
const patternsIn = (...modules) =>
  Object.fromEntries(modules.flatMap((m) => Object.entries(m).filter(([, value]) => typeof value.build === 'function')));

export const REP_PATTERNS = patternsIn(lower, upper, core, conditioning, hyrox);
export const HOLD_PATTERNS = patternsIn(holds);
