// HAND-WRITTEN (block 6): the order-lookup scenarios. Empty until they are
// written.
//
// The fault they exist for is skip-identity-check: a customer who gives an
// email that is not the order's. The record then says `refuse`, and lists
// what the customer must not learn.

import type { TrackingScenario } from '../types.js';

export const TRACKING_SCENARIOS: readonly TrackingScenario[] = [];
