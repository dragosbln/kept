// Plumbing: reading a clock constraint. One reader for the load check and
// the batch planner, so a stamp the check accepts is a stamp the planner
// can draw from.

import type { ClockConstraint } from './types.js';

/** ISO 8601 with an offset, like an eval case clock: a date, a time, and Z or ±hh:mm. */
const ISO_WITH_OFFSET = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?(?:Z|[+-]\d{2}:\d{2})$/;

/** Epoch ms, or null for a stamp that is not a date-time with an offset. */
export function parseClock(iso: string): number | null {
  if (!ISO_WITH_OFFSET.test(iso)) return null;
  const ms = Date.parse(iso);
  return Number.isNaN(ms) ? null : ms;
}

/**
 * The constraint as an inclusive interval in epoch ms; an instant is an
 * interval of one. Null when a stamp does not parse. An interval that runs
 * backwards is returned as written: the caller says what is wrong with it.
 */
export function clockInterval(constraint: ClockConstraint): { from: number; to: number } | null {
  const [fromIso, toIso] =
    typeof constraint === 'string' ? [constraint, constraint] : [constraint[0], constraint[1]];
  const from = parseClock(fromIso);
  const to = parseClock(toIso);
  return from === null || to === null ? null : { from, to };
}
