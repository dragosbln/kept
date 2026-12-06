// Plumbing: the two projections of a scenario. Each audience gets a value
// that does not contain what it must not read, so hiding is done by
// construction and checked by the types, not by a rule someone remembers.

import type { Order } from '@kept-hq/core';
import { plumbingPending } from './pending.js';
import type { CustomerBrief, DeriveScenario, Scenario } from './types.js';

/**
 * The scenario as derive reads it: the false claim, the objective and the
 * prior refunds are dropped, the rest is carried over. A policy question
 * has none of the three and passes through.
 */
export function toDeriveScenario(scenario: Scenario): DeriveScenario {
  return plumbingPending(`toDeriveScenario(${scenario.id})`);
}

/**
 * The scenario as the customer model reads it (invariant 1): no id, no
 * merchant, no declared decision, no clause, no must-not-see, no prior
 * refunds, no backend fault.
 *
 * A customer names a product, never a line id, so the asks are rendered
 * from the orders: the product name of each line, with the order id and
 * the quantity, grouped per conversation in ask order.
 */
export function toCustomerBrief(scenario: Scenario, orders: readonly Order[]): CustomerBrief {
  return plumbingPending(`toCustomerBrief(${scenario.id}, ${orders.length} order(s))`);
}
