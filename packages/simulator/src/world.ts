// Plumbing: a scenario's world, in the shape the eval runner's factory
// already takes. The simulator builds no agent of its own: it hands the
// host the same RunWorld an eval case would, so a simulated conversation
// runs through the code a real one does.

import type { FaultToggle } from '@kept-hq/core';
import type { RunWorld } from '@kept-hq/evals';
import { plumbingPending } from './pending.js';
import type { Scenario } from './types.js';

/**
 * A fresh world for one run.
 *
 * - the store is the scenario's merchant, and the knowledge base is the
 *   ingested corpus;
 * - one clock, started at `clock` and never advanced: every conversation
 *   of the run happens at it (invariant 6);
 * - the orders are the demo seed aged from that clock, so "delivered six
 *   days ago" holds at any sampled clock and a refund or tracking record
 *   does not move with it;
 * - a refund scenario's prior refunds become ledger records through the
 *   eval fixture builder, and its backend fault wraps the backend; the
 *   other kinds have neither;
 * - the policy is the default one: scenarios declare no caps of their own;
 * - the toggles are the batch's. They reach the factory and nothing else:
 *   derive is given a slice of this world that has none (invariant 9).
 */
export function buildWorld(
  scenario: Scenario,
  clock: number,
  faultToggles: readonly FaultToggle[],
): RunWorld {
  return plumbingPending(`buildWorld(${scenario.id}, ${clock}, ${faultToggles.length} toggle(s))`);
}
