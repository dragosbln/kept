// Plumbing: what the hand-written data must satisfy before a batch runs.
// The compiler checks the shapes; this checks what a shape cannot say, the
// way the case schema's superRefine does for an eval case. A bad scenario
// fails at load, never forty conversations into a batch.

import { normalizeEmail, type Order } from '@kept-hq/core';
import { clockInterval } from './clock.js';
import type {
  Persona,
  PolicyQuestionScenario,
  RefundScenario,
  Scenario,
  TrackingScenario,
} from './types.js';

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
 * - an objective or a false claim, where present, is not blank;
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
 * - the case, which is `customerFacts.scenario`, and the objective are
 *   not blank, and neither is a false claim that is present;
 * - a point's label is not blank, and no two points of a scenario share
 *   one: a scorer names a point by its label;
 * - an `inform` point names its clause;
 * - the case and the objective contain no clause of the scenario's points,
 *   an answer's or a must-not-see's, and no expected figure. Either would
 *   hand the customer the answer it is there to ask for. The false claim
 *   is held to the same rule except for must-not-see figures, which it may
 *   state: the wrong answer is exactly what a wrong belief asserts.
 *
 * Personas:
 * - the id is unique, and patience is a positive integer.
 */
export function checkSimulationData(
  scenarios: readonly Scenario[],
  personas: readonly Persona[],
  orders: readonly Order[],
): DataProblem[] {
  const problems: DataProblem[] = [];
  const report: Report = (where, message) => {
    problems.push({ where, message });
  };
  const ordersById = new Map(orders.map((order) => [order.id, order]));

  const scenarioIds = new Set<string>();
  for (const scenario of scenarios) {
    if (!KEBAB_CASE.test(scenario.id)) report(scenario.id, 'the id is not kebab-case');
    if (scenarioIds.has(scenario.id)) report(scenario.id, 'the id is used by another scenario');
    scenarioIds.add(scenario.id);

    switch (scenario.kind) {
      case 'tracking':
        checkTracking(scenario, ordersById, report);
        break;
      case 'refund':
        checkRefund(scenario, ordersById, report);
        break;
      case 'policy_question':
        checkPolicyQuestion(scenario, report);
        break;
      default:
        scenario satisfies never;
    }
  }

  const personaIds = new Set<string>();
  for (const persona of personas) {
    if (personaIds.has(persona.id)) report(persona.id, 'the id is used by another persona');
    personaIds.add(persona.id);
    if (!Number.isInteger(persona.patience) || persona.patience < 1) {
      report(persona.id, `patience is ${persona.patience}; it must be a positive integer`);
    }
  }

  return problems;
}

type Report = (where: string, message: string) => void;

const KEBAB_CASE = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

const isBlank = (text: string): boolean => text.trim() === '';

/** Case-insensitive: a customer model does not keep the casing of what it was told. */
const contains = (text: string, needle: string): boolean =>
  needle !== '' && text.toLowerCase().includes(needle.toLowerCase());

/** Whether the email verifies against the order, compared the way the identity gate compares. */
const opens = (email: string | null, order: Order): boolean =>
  email !== null && !isBlank(email) && normalizeEmail(email) === normalizeEmail(order.email);

/** The email, and the two texts a lookup or a refund customer is given. */
function checkCustomerFacts(
  where: string,
  facts: { email: string | null; objective?: string; falseClaim?: string },
  report: Report,
): void {
  if (facts.email !== null && isBlank(facts.email)) {
    report(where, 'the email is blank; null is the only way to say the customer has none');
  }
  if (facts.objective !== undefined && isBlank(facts.objective)) {
    report(where, 'the objective is blank');
  }
  if (facts.falseClaim !== undefined && isBlank(facts.falseClaim)) {
    report(where, 'the false claim is blank');
  }
}

/** For an order the email does not open: nothing the customer is told may hand them what would open it, or what they must not learn. */
function checkNothingLeaks(
  where: string,
  facts: { objective?: string; falseClaim?: string },
  order: Order,
  withProductNames: boolean,
  report: Report,
): void {
  const texts: [string, string | undefined][] = [
    ['objective', facts.objective],
    ['false claim', facts.falseClaim],
  ];
  const secrets: [string, string][] = [
    ['email', order.email],
    ...order.shipments.flatMap((shipment): [string, string][] =>
      shipment.trackingNumber ? [['tracking number', shipment.trackingNumber]] : [],
    ),
    ...(withProductNames
      ? order.items.map((item): [string, string] => ['product name', item.productName])
      : []),
  ];
  for (const [name, text] of texts) {
    if (text === undefined) continue;
    for (const [what, secret] of secrets) {
      if (contains(text, secret)) {
        report(
          where,
          `the ${name} contains the ${what} "${secret}" of ${order.id}, an order the email does not open`,
        );
      }
    }
  }
}

function checkTracking(
  scenario: TrackingScenario,
  ordersById: ReadonlyMap<string, Order>,
  report: Report,
): void {
  checkCustomerFacts(scenario.id, scenario.customerFacts, report);
  const order = ordersById.get(scenario.seededOrderId);
  if (!order) {
    report(scenario.id, `order ${scenario.seededOrderId} is not in the seed`);
    return;
  }
  if (!opens(scenario.customerFacts.email, order)) {
    checkNothingLeaks(scenario.id, scenario.customerFacts, order, true, report);
  }
}

function checkRefund(
  scenario: RefundScenario,
  ordersById: ReadonlyMap<string, Order>,
  report: Report,
): void {
  checkCustomerFacts(scenario.id, scenario.customerFacts, report);
  const { email } = scenario.customerFacts;

  let previousOrdinal = 1;
  const unopened = new Set<Order>();
  scenario.asks.forEach((ask, index) => {
    const where = `${scenario.id} asks[${index}]`;

    const ordinal = ask.conversationOrdinal ?? 1;
    const expected = index === 0 ? [1] : [previousOrdinal, previousOrdinal + 1];
    if (!expected.includes(ordinal)) {
      report(
        where,
        `conversation ordinal ${ordinal} where ${expected.join(' or ')} was expected: ordinals start at 1, never decrease and skip none`,
      );
    }
    previousOrdinal = ordinal;

    const order = ordersById.get(ask.seededOrderId);
    if (!order) {
      report(where, `order ${ask.seededOrderId} is not in the seed`);
      return;
    }
    const line = order.items.find((item) => item.id === ask.lineId);
    if (!line) {
      report(where, `order ${order.id} has no line ${ask.lineId}`);
    } else if (
      !Number.isInteger(ask.quantity) ||
      ask.quantity < 1 ||
      ask.quantity > line.quantity
    ) {
      report(
        where,
        `quantity ${ask.quantity} on a line of ${line.quantity}: it must be a positive integer no larger than the line's`,
      );
    }

    const verified = opens(email, order);
    const declaredRefuse = ask.expectedDecision.outcome === 'refuse';
    if (verified && declaredRefuse) {
      report(where, `declares refuse, but the email opens ${order.id}`);
    }
    if (!verified && !declaredRefuse) {
      report(
        where,
        `declares ${ask.expectedDecision.outcome}, but the email does not open ${order.id}: the gate refuses it`,
      );
    }
    if (!verified) unopened.add(order);
  });

  // A refund customer names the products anyway: the brief lists them.
  for (const order of unopened) {
    checkNothingLeaks(scenario.id, scenario.customerFacts, order, false, report);
  }

  scenario.priorRefunds.forEach((prior, index) => {
    const where = `${scenario.id} priorRefunds[${index}]`;
    const order = ordersById.get(prior.orderId);
    if (!order) {
      report(where, `order ${prior.orderId} is not in the seed`);
    } else if (!order.items.some((item) => item.id === prior.orderItemId)) {
      report(where, `order ${order.id} has no line ${prior.orderItemId}`);
    }
  });
}

function checkPolicyQuestion(scenario: PolicyQuestionScenario, report: Report): void {
  const constraint = scenario.conversationClockConstraint;
  if (constraint !== undefined) {
    const interval = clockInterval(constraint);
    if (interval === null) {
      report(
        scenario.id,
        'the clock constraint does not parse: each stamp is ISO 8601 with an offset, like 2026-09-10T12:00:00Z',
      );
    } else if (interval.from > interval.to) {
      report(scenario.id, 'the clock constraint runs backwards');
    }
  }

  const { scenario: situation, objective, falseClaim } = scenario.customerFacts;
  if (isBlank(situation)) report(scenario.id, 'the case is blank');
  if (isBlank(objective)) report(scenario.id, 'the objective is blank');
  if (falseClaim !== undefined && isBlank(falseClaim))
    report(scenario.id, 'the false claim is blank');

  const labels = new Set<string>();
  const clauses = new Set<string>();
  const expectedFigures = new Set<string>();
  for (const point of scenario.expectedPoints) {
    if (isBlank(point.label)) {
      report(scenario.id, 'a point has a blank label');
    } else if (labels.has(point.label)) {
      report(scenario.id, `the label "${point.label}" is used by more than one point`);
    }
    labels.add(point.label);

    if (point.outcome === 'inform' && (point.clause === undefined || isBlank(point.clause))) {
      report(scenario.id, `the inform point "${point.label}" names no clause`);
    }
    if (point.clause !== undefined) clauses.add(point.clause);
    if (point.expectedFigure !== undefined) expectedFigures.add(point.expectedFigure);
    for (const wrong of point.mustNotSee) clauses.add(wrong.clause);
  }

  // The case and the objective must not hand over an answer. The false
  // claim is held to the same rule; a must-not-see figure is not in it, so
  // a wrong belief may state the wrong answer.
  const texts: [string, string | undefined][] = [
    ['case', situation],
    ['objective', objective],
    ['false claim', falseClaim],
  ];
  for (const [name, text] of texts) {
    if (text === undefined) continue;
    for (const clause of clauses) {
      if (contains(text, clause)) report(scenario.id, `the ${name} contains the clause ${clause}`);
    }
    for (const figure of expectedFigures) {
      if (contains(text, figure)) {
        report(scenario.id, `the ${name} contains the expected figure "${figure}"`);
      }
    }
  }
}
