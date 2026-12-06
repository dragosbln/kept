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
 * done mark, and the one rule about facts, which is to say only what the
 * brief gives and to stay vague where the brief is silent. The host builds
 * the customer's ModelClient from it.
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
