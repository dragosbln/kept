// Plumbing: the two projections of a scenario. Each audience gets a value
// that does not contain what it must not read, so hiding is done by
// construction and checked by the types, not by a rule someone remembers.

import type { Order } from '@kept-hq/core';
import { plumbingPending } from './pending.js';
import type { CustomerBrief, DeriveScenario, Scenario } from './types.js';

/**
 * The scenario as derive reads it: the false claim, the objective (a
 * lookup's too) and the prior refunds are dropped, the rest is carried
 * over. A null email stays null: it is a fact about identity, and derive
 * reads it as an email that opens nothing.
 *
 * A policy question loses its customer facts whole: the case, the
 * objective and the false claim. What is left is the points and the clock
 * constraint, which is all the record is made from.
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
 *
 * The email is carried as written, null included, and never marked right
 * or wrong: whether it opens the order is the record's to know. A lookup's
 * objective is carried when the scenario has one.
 *
 * A policy question's brief is its customer facts and nothing else: the
 * case, the objective and the false claim, as written. No point reaches
 * it, not even a label: a label names what the key is looking for. The
 * orders are not read for it.
 */
export function toCustomerBrief(scenario: Scenario, orders: readonly Order[]): CustomerBrief {
  return plumbingPending(`toCustomerBrief(${scenario.id}, ${orders.length} order(s))`);
}
