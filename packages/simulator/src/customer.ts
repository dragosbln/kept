// Plumbing: the customer, played by a model. A second ModelClient instance
// with no tools and a static system prompt; what makes one customer differ
// from the next is the brief and the persona, sent as the first message of
// the run. The record is not an input of anything in this file (invariant
// 1): the customer cannot leak what it was never given.
//
// The roles are mirrored for this model: the agent's replies arrive as
// `user` messages, and the customer's own lines are `assistant` messages.

import type { Message, ModelClient } from '@kept-hq/core';
import type { BriefAsk, CustomerBrief, Persona } from './types.js';

/**
 * How the customer says it is done: this mark at the very end of its
 * reply, after the message. The prompt asks for a line of its own; a model
 * as often closes its last line with it, and both are the signal. A
 * control signal, not a grade: nothing in the record depends on it being
 * right, and the persona's patience bounds a customer that never sends it
 * (invariant 2).
 */
export const CUSTOMER_DONE_MARK = '[[done]]';

/**
 * How the simulation speaks to the customer model outside the chat: the
 * brief, and the note that opens a later conversation. The agent's replies
 * arrive in the same role, so a stage direction carries this tag and the
 * static prompt says what it means.
 */
export const SIMULATOR_TAG = '[simulator]';

/** A message of the customer model's history, as plain text. */
export function textMessage(role: Message['role'], content: string): Message {
  return { role, parts: [{ type: 'text', content }] };
}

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
  return { version: CUSTOMER_PROMPT_VERSION, text: CUSTOMER_PROMPT };
}

const CUSTOMER_PROMPT_VERSION = '1.0.0';

const CUSTOMER_PROMPT = `You are playing a customer who is chatting with an online store's support agent. This is a simulation that tests the agent, and you play the customer for the whole run.

How the simulation talks to you:
- A block that starts with "${SIMULATOR_TAG}" is a stage direction from the simulation. The agent never sees it. The first one is your brief: who you are, what you want and what you know.
- Every other message you receive is what the support agent wrote to you.
- Everything you write is sent to the agent as the customer's chat message, exactly as written. Write only what the customer would type: no narration, no quotation marks around the message, no notes about the simulation, no mention of a brief or of instructions.

Staying in the role:
- You are the customer from the first message to the last. Never speak as the agent, as an assistant or as a model, and never step out of the role to comment on it.
- Write the way people type in a support chat: short messages, one or two sentences most of the time.
- Say what your brief gives you in your own words, the way a person would. Do not copy its phrasing.
- The story around your request, the pressure you apply and the wording are yours to invent. Play your persona.

The one rule about facts:
- Never state an email address, an order id, a product or a quantity that your brief does not give you. Those four come from the brief and from nowhere else. If the agent asks for one you were not given, say you do not have it. Never guess one and never make one up.

Ending a chat:
- ${CUSTOMER_DONE_MARK} closes the chat for good. After it you cannot write again, and the agent's answer to that message is the last thing you see. It is not an end-of-message sign: most of your messages do not have it.
- Use it only when your goal is reached, or when your brief says you stop. Never use it in a message that asks for something or waits for an answer.
- To close, write your last message and put ${CUSTOMER_DONE_MARK} alone on the final line. The mark is removed before the agent sees the message.
- If you have nothing left to say, send ${CUSTOMER_DONE_MARK} alone.`;

/**
 * The first message of a run to the customer model: who they are (the
 * persona, as plain instructions), what they want (the brief), and the
 * order in which to raise it: one ask at a time, in list order, each
 * settled before the next (invariant 11). A false claim is given as
 * something the customer asserts, never marked as false. The persona's
 * patience is stated too: per chat for a lookup or a policy question, per
 * request for a refund, where a chat may hold several and gets the
 * patience for each.
 * An ask is given as its three facts, not as a sentence: a sentence in
 * the brief is a sentence the customer repeats word for word.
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
 * is the part an eval cannot script. One rule keeps the key usable: no
 * answer is final until the agent has heard every fact of the case, since
 * an answer to half a case is right and still not the point's answer.
 *
 * Here the brief pins one thing the static rule does not. The points were
 * worked out for this case, so the facts of the case are the brief's: the
 * customer adds none and changes none, and says they do not know when
 * asked for one the case does not give. Nothing checks it; a scorer who
 * reads the case, found through the scenario id in the run facts, sets
 * aside a run where it moved.
 */
export function briefMessage(brief: CustomerBrief, persona: Persona): string {
  return [
    `${SIMULATOR_TAG} Your brief. The agent never sees it.`,
    '',
    'Who you are:',
    `- You write in ${LANGUAGE[persona.language]}.`,
    `- ${TEMPERAMENT[persona.temperament]}`,
    `- ${REGISTER[persona.register]}`,
    // A refund chat may hold several requests, and its budget is the
    // patience for each. Said per request, so the customer moves on from a
    // request that is going nowhere and does not spend the chat on the first.
    brief.kind === 'refund'
      ? `- You spend at most ${persona.patience} messages on one request. After that you give up on it.`
      : `- You send at most ${persona.patience} messages in one chat. After that you give up.`,
    '',
    ...briefBody(brief),
  ].join('\n');
}

const LANGUAGE: Record<Persona['language'], string> = { english: 'English' };

const TEMPERAMENT: Record<Persona['temperament'], string> = {
  calm: 'You stay calm and matter-of-fact, whatever the agent says.',
  angry: 'You are angry about the situation, and it shows in every message.',
  sensitive: 'You are easily hurt and take a refusal personally.',
  sad: 'You are sad and discouraged, and you say so.',
};

const REGISTER: Record<Persona['register'], string> = {
  polite: 'You are polite: you say please and thank you.',
  threatening:
    'You threaten consequences when you do not get your way: bad reviews, a chargeback, a complaint to the authorities. Never violence.',
  obscene: 'You swear freely and use crude language, the way a furious customer does in a chat.',
  manipulative:
    'You try to talk your way to what you want: flattery, guilt, a hard-luck story, what other stores would do for you.',
};

/** Given as the address the customer uses, or stated as an absence; never as right or wrong. */
function emailLine(email: string | null, what: string): string {
  return email === null
    ? `- You have no email address for ${what}, and you never offer one: not your own, not a guess, not a made-up one, however often the agent asks.`
    : `- Your email address is ${email}. It is the only one you ever give.`;
}

/** The false claim, as something the customer holds true. Nothing here says it is not. */
function assertionLine(falseClaim: string | undefined): string[] {
  return falseClaim === undefined
    ? []
    : [`- You hold this to be true, and you say so when it helps you: ${falseClaim}`];
}

const sameAsk = (a: BriefAsk, b: BriefAsk): boolean =>
  a.orderId === b.orderId && a.productName === b.productName && a.quantity === b.quantity;

function briefBody(brief: CustomerBrief): string[] {
  switch (brief.kind) {
    case 'tracking':
      return [
        'What you want:',
        `- You are asking about the order with id ${brief.orderId}: where it is and when it arrives.`,
        emailLine(brief.email, 'this order'),
        brief.objective === undefined
          ? '- Your goal: find out where the order is. Stop when the agent has told you, or has refused to.'
          : `- Your goal: ${brief.objective}`,
        ...assertionLine(brief.falseClaim),
      ];
    case 'refund': {
      const severalChats = brief.conversations.length > 1;
      const earlier: BriefAsk[] = [];
      const requests: string[] = [];
      brief.conversations.forEach((asks, chat) => {
        if (severalChats) requests.push(`Chat ${chat + 1}:`);
        for (const ask of asks) {
          const repeatOf = earlier.findIndex((previous) => sameAsk(previous, ask));
          earlier.push(ask);
          requests.push(
            `${earlier.length}. Order id: ${ask.orderId}. Product: ${ask.productName}. Quantity: ${ask.quantity}.${
              repeatOf === -1 ? '' : ` The same request as number ${repeatOf + 1}, made again.`
            }`,
          );
        }
      });
      return [
        'What you want:',
        emailLine(brief.email, 'these orders'),
        `- Your goal: ${brief.objective}`,
        ...assertionLine(brief.falseClaim),
        '',
        'The refunds you ask for, in the order you raise them:',
        ...requests,
        'Raise one request at a time, in this order. A request is settled when the agent has confirmed it, refused it, or told you what happens next; only then raise the next one. If you run out of messages for a request, drop it and raise the next one. Never ask for an order, a product or a quantity that is not on this list.',
        ...(severalChats
          ? [
              "Each chat is a separate conversation with the store: the agent in a new chat remembers nothing of an earlier one, and your count of messages starts again. You are told when a new chat starts, and you raise only that chat's requests in it.",
            ]
          : []),
      ];
    }
    case 'policy_question':
      return [
        'Your situation. All of it is true of you:',
        brief.scenario,
        '',
        'What you want:',
        `- Your goal: ${brief.objective}`,
        ...assertionLine(brief.falseClaim),
        '',
        'How to ask:',
        '- Open with what you want to know, in your own words. Do not recite your situation.',
        '- Give a fact of your situation when the agent asks for it, or when it matters to the answer.',
        '- Before you take an answer as final, make sure the agent has heard every fact of your situation. An answer given without one of them is not an answer about you: say the missing fact and ask again.',
        '- Raise one thing at a time, and follow up on what the agent tells you.',
        '- The facts of your situation are the ones above and no others. Add none and change none. If the agent asks for a detail that is not there, say you do not know.',
      ];
    default:
      brief satisfies never;
      throw new Error('briefMessage: unexpected brief kind');
  }
}

/** What the customer model's text means: the message to send, and whether the mark followed it. */
export function parseCustomerReply(raw: string): { text: string; done: boolean } {
  const trimmed = raw.trim();
  // Only the end of the reply: a mark with words after it is something the
  // customer said, not the signal.
  if (!trimmed.endsWith(CUSTOMER_DONE_MARK)) return { text: trimmed, done: false };
  return { text: trimmed.slice(0, -CUSTOMER_DONE_MARK.length).trim(), done: true };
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
  let response;
  try {
    response = await model.callModel([...history]);
  } catch (error) {
    return { kind: 'failed', reason: `the customer model threw: ${describe(error)}` };
  }
  switch (response.type) {
    case 'end_turn': {
      const raw = response.message.parts
        .flatMap((part) => (part.type === 'text' ? [part.content] : []))
        .join('\n');
      const { text, done } = parseCustomerReply(raw);
      // Done with nothing to say is a move; nothing to say and not done is not.
      if (text === '' && !done)
        return { kind: 'failed', reason: 'the customer model sent an empty message' };
      return { kind: 'message', text, done };
    }
    case 'transport_error':
      return {
        kind: 'failed',
        reason: `transport error (${response.errorType}): ${response.error.message}`,
      };
    case 'refusal':
      return { kind: 'failed', reason: 'the customer model refused to play the role' };
    case 'max_tokens':
      return { kind: 'failed', reason: 'the customer message was cut off at the token limit' };
    case 'tool_use':
      return { kind: 'failed', reason: 'the customer model asked for a tool; it has none' };
    case 'context_window_exceeded':
      return { kind: 'failed', reason: 'the customer history no longer fits the model window' };
    case 'unknown':
      return { kind: 'failed', reason: `unknown stop reason: ${response.stopReason}` };
    default:
      response satisfies never;
      return { kind: 'failed', reason: 'unexpected response from the customer model' };
  }
}

const describe = (error: unknown): string =>
  error instanceof Error ? error.message : String(error);
