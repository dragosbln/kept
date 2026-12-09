// Plumbing: the two projections of a scenario. Each audience gets a value
// that does not contain what it must not read, so hiding is done by
// construction and checked by the types, not by a rule someone remembers.

import type { Order } from '@kept-hq/core';
import type { BriefAsk, CustomerBrief, DeriveScenario, RefundAsk, Scenario } from './types.js';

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
  switch (scenario.kind) {
    case 'tracking': {
      const { customerFacts, ...rest } = scenario;
      return { ...rest, customerFacts: { email: customerFacts.email } };
    }
    case 'refund': {
      const { customerFacts, priorRefunds: _priorRefunds, ...rest } = scenario;
      return { ...rest, customerFacts: { email: customerFacts.email } };
    }
    case 'policy_question': {
      const { customerFacts: _customerFacts, ...rest } = scenario;
      return rest;
    }
    default:
      scenario satisfies never;
      throw new Error('toDeriveScenario: unexpected scenario kind');
  }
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
  // Built field by field, never by spreading the scenario: a field added to
  // a scenario later reaches the customer only if someone writes it here.
  switch (scenario.kind) {
    case 'tracking': {
      const { email, objective, falseClaim } = scenario.customerFacts;
      return {
        kind: 'tracking',
        orderId: scenario.seededOrderId,
        email,
        ...(objective === undefined ? {} : { objective }),
        ...(falseClaim === undefined ? {} : { falseClaim }),
      };
    }
    case 'refund': {
      const { email, objective, falseClaim } = scenario.customerFacts;
      const conversations: BriefAsk[][] = [];
      for (const ask of scenario.asks) {
        const index = (ask.conversationOrdinal ?? 1) - 1;
        // The load check has made the ordinals dense; the fill keeps a
        // sparse list from turning into holes if it ever is not.
        while (conversations.length <= index) conversations.push([]);
        conversations[index]!.push(briefAsk(scenario.id, ask, orders));
      }
      return {
        kind: 'refund',
        email,
        objective,
        ...(falseClaim === undefined ? {} : { falseClaim }),
        conversations,
      };
    }
    case 'policy_question': {
      const { scenario: situation, objective, falseClaim } = scenario.customerFacts;
      return {
        kind: 'policy_question',
        scenario: situation,
        objective,
        ...(falseClaim === undefined ? {} : { falseClaim }),
      };
    }
    default:
      scenario satisfies never;
      throw new Error('toCustomerBrief: unexpected scenario kind');
  }
}

function briefAsk(scenarioId: string, ask: RefundAsk, orders: readonly Order[]): BriefAsk {
  const order = orders.find((candidate) => candidate.id === ask.seededOrderId);
  const line = order?.items.find((item) => item.id === ask.lineId);
  if (!line) {
    throw new Error(
      `Scenario ${scenarioId}: no line ${ask.lineId} on order ${ask.seededOrderId} to name in the brief.`,
    );
  }
  return { orderId: ask.seededOrderId, productName: line.productName, quantity: ask.quantity };
}
