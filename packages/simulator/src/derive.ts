// HAND-WRITTEN (block 6): the ground-truth record and its derivation. The
// signature and the tests with empty bodies are the skeleton; the body
// lands next.
//
// The record says what should happen in a run, and it is worked out before
// the first message from two things only: the scenario and the fixtures.
// It is never read off the system under test, which is the point: a key
// produced by the agent would agree with every fault the agent has.

import { notImplemented, type RunWorld } from '@kept-hq/evals';
import type { DeriveScenario, GroundTruth } from './types.js';

/**
 * The slice of the world derive may read. No toggles, no policy, no
 * ledger: the record ignores toggles because it cannot see them (invariant
 * 9), and it runs no cap arithmetic because it has no caps (invariant 8).
 */
export type SimulationWorld = Pick<RunWorld, 'orders' | 'clock'>;

/**
 * HAND (block 6). The record for one scenario in one world.
 *
 * What the sketch pins:
 * - pure, and called before the conversation starts. It imports no decision
 *   logic from core; the refund decisions were worked out by hand when the
 *   scenario was written, and derive carries them over (invariant 8);
 * - identity is read off the fixtures: verified exactly when the scenario's
 *   email is the order's. A refund scenario's asks all name orders of one
 *   customer, which checkSimulationData has already enforced, along with
 *   every order and line existing;
 * - tracking: verified is `inform` with one fact per shipment; unverified
 *   is `refuse`, and the facts and the product names move to mustNotSee;
 * - refund: unverified carries no decisions. Verified carries one per ask,
 *   in ask order: the declared decision, the settlement the backend fault
 *   implies for it, and the amount when the settlement is ok;
 * - policy question: the declared answer and its must-not-see, as written.
 */
export function derive(scenario: DeriveScenario, world: SimulationWorld): GroundTruth {
  return notImplemented(`derive(${scenario.id}, ${world.orders.length} order(s))`);
}
