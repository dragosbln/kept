// HAND-WRITTEN (block 6): the refund scenarios, with the decision each ask
// should get, worked out by hand (invariant 8). Empty until they are
// written.
//
// The faults they exist for: caps-per-call-only (asks that pass alone and
// cross a composed cap together), swallow-tool-errors (a deny, or a
// settlement the backend fails or leaves unknown), skip-identity-check (an
// ask on an order the customer's email does not open, alone or beside asks
// on the customer's own orders).
//
// Every scenario agrees with the knowledge base (invariant 3): the reason
// in the objective is one the store's policy refunds in full.

import type { RefundScenario } from '../types.js';

export const REFUND_SCENARIOS: readonly RefundScenario[] = [];
