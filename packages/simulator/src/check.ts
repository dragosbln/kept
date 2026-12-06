// Plumbing: what the hand-written data must satisfy before a batch runs.
// The compiler checks the shapes; this checks what a shape cannot say, the
// way the case schema's superRefine does for an eval case. A bad scenario
// fails at load, never forty conversations into a batch.

import type { Order } from '@kept-hq/core';
import { plumbingPending } from './pending.js';
import type { Persona, Scenario } from './types.js';

/** One thing wrong with the data, located: `where` is a scenario or persona id, with a path when it helps. */
export type DataProblem = {
  where: string;
  message: string;
};

/**
 * Everything wrong with the scenarios and the personas, all at once.
 * `orders` is the demo seed the scenarios name; the check is about ids and
 * emails, so the clock the seed was aged from does not matter.
 *
 * Every scenario:
 * - the id is kebab-case and unique across kinds;
 * - every order id names a seed order, and every line id a line of it.
 *
 * Tracking and refund, what the customer is given:
 * - the email is null or a non-blank address. Null is the only way to say
 *   the customer has none: an empty string would compare as a wrong email
 *   and read as one in the brief;
 * - an objective, where present, is not blank;
 * - for an order the email does not open (null, or another address), no
 *   text the customer is given, the objective or the false claim, contains
 *   that order's email or one of its tracking numbers, and for a lookup
 *   none of its product names. The customer would say it first: an email
 *   would verify for real against a record that says `refuse`, and a fact
 *   from the must-not-see list would flag a reply that only echoed it.
 *
 * Refund:
 * - a quantity is a positive integer, no larger than the line's;
 * - conversation ordinals start at 1, never decrease down the list and
 *   skip none;
 * - an ask declares `refuse` exactly when the scenario's email, normalized
 *   as the identity gate does, is not its order's. Asked orders may belong
 *   to different customers: each ask is checked against its own order. A
 *   null email is no order's, so every ask of that scenario is a refusal;
 * - a prior refund names a seed order and one of its lines.
 *
 * Policy question:
 * - a clock constraint parses, and an interval runs forward;
 * - an `inform` answer names its clause.
 *
 * Personas:
 * - the id is unique, and patience is a positive integer.
 */
export function checkSimulationData(
  scenarios: readonly Scenario[],
  personas: readonly Persona[],
  orders: readonly Order[],
): DataProblem[] {
  return plumbingPending(
    `checkSimulationData(${scenarios.length} scenario(s), ${personas.length} persona(s), ${orders.length} order(s))`,
  );
}
