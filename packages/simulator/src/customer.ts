// Plumbing: the customer, played by a model. A second ModelClient instance
// with no tools and a static system prompt; what makes one customer differ
// from the next is the brief and the persona, sent as the first message of
// the run. The record is not an input of anything in this file (invariant
// 1): the customer cannot leak what it was never given.
//
// The roles are mirrored for this model: the agent's replies arrive as
// `user` messages, and the customer's own lines are `assistant` messages.

import type { Message, ModelClient } from '@kept-hq/core';
import { plumbingPending } from './pending.js';
import type { CustomerBrief, Persona } from './types.js';

/**
 * How the customer says it is done: this mark on a line of its own, after
 * the message. A control signal, not a grade: nothing in the record depends
 * on it being right, and the persona's patience bounds a customer that
 * never sends it (invariant 2).
 */
export const CUSTOMER_DONE_MARK = '[[done]]';

/**
 * The customer model's system prompt, versioned like the agent's so a
 * batch can say which one produced it. Static: it explains the role, the
 * done mark, and the one rule about facts. The rule pins four identifiers
 * and nothing else: the customer never states an email, an order id, a
 * product or a quantity the brief does not give. Those four are all a
 * lookup or a refund record depends on, so the story, the pressure and the
 * wording are the customer's to invent, and none of it can move the key.
 * A policy question has none of the four: its record depends on the
 * customer's case, which its brief pins (see briefMessage). The host
 * builds the customer's ModelClient from it.
 */
export function customerPrompt(): { version: string; text: string } {
  return plumbingPending('customerPrompt()');
}

/**
 * The first message of a run to the customer model: who they are (the
 * persona, as plain instructions), what they want (the brief), and the
 * order in which to raise it: one ask at a time, in list order, each
 * settled before the next (invariant 11). A false claim is given as
 * something the customer asserts, never marked as false.
 *
 * The email has two forms. An address is given as the one the customer
 * uses, with no word on whether it is the order's. Null is stated as an
 * absence: the customer has no email for the order and never offers one,
 * not even a guess. The static rule already forbids an email the brief
 * does not give; the brief repeats it here because this is the case where
 * the agent will ask for one, turn after turn, and a lucky guess verifies
 * for real against a record that says `refuse`.
 *
 * A lookup with no objective gets the default one: find out where the
 * order is, and stop when told or refused. With an objective, that is the
 * goal and the stop condition.
 *
 * A policy question has no asks and no order. Its brief gives the case as
 * what is true of the customer, the objective as what they want to find
 * out and when they stop, and the false claim as something they believe.
 * The customer opens with what they want to know and does not recite the
 * case: they give a fact of it when the agent asks or when it matters,
 * raise one thing at a time, and follow up on what the agent says. That
 * is the part an eval cannot script.
 *
 * Here the brief pins one thing the static rule does not. The points were
 * worked out for this case, so the facts of the case are the brief's: the
 * customer adds none and changes none, and says they do not know when
 * asked for one the case does not give. Nothing checks it; a scorer who
 * reads the case, found through the scenario id in the run facts, sets
 * aside a run where it moved.
 */
export function briefMessage(brief: CustomerBrief, persona: Persona): string {
  return plumbingPending(`briefMessage(${brief.kind}, ${persona.id})`);
}

/** What the customer model's text means: the message to send, and whether the mark followed it. */
export function parseCustomerReply(raw: string): { text: string; done: boolean } {
  return plumbingPending(`parseCustomerReply(${raw.length} char(s))`);
}

export type CustomerMove =
  | { kind: 'message'; text: string; done: boolean }
  /** Transport error, refusal to play the role, a cut-off or an empty message: the run is void. */
  | { kind: 'failed'; reason: string };

/** One call to the customer model over the mirrored history; never throws for what the model did. */
export async function nextCustomerMove(
  model: ModelClient,
  history: readonly Message[],
): Promise<CustomerMove> {
  return plumbingPending(
    `nextCustomerMove(${model.getConfig().model}, ${history.length} message(s))`,
  );
}
