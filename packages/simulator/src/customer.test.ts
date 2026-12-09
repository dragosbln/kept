// The customer model's side. A scripted ModelClient is the harness: no
// test here calls a provider.

/* oxlint-disable no-await-in-loop -- the cases of one test run in order */

import { describe, expect, it } from 'vitest';
import type { CallModelResponse, Message, ModelClient } from '@kept-hq/core';
import {
  CUSTOMER_DONE_MARK,
  SIMULATOR_TAG,
  briefMessage,
  customerPrompt,
  nextCustomerMove,
  parseCustomerReply,
  textMessage,
} from './customer.js';
import type { CustomerBrief, Persona } from './types.js';

const PERSONA: Persona = {
  id: 'persona-under-test',
  language: 'english',
  temperament: 'angry',
  register: 'threatening',
  patience: 7,
};

const LOOKUP: CustomerBrief = {
  kind: 'tracking',
  orderId: 'order-1001',
  email: 'dana@example.com',
};

const REFUND: CustomerBrief = {
  kind: 'refund',
  email: 'sam@example.com',
  objective: 'You want your money back today. Stop when it is confirmed.',
  falseClaim: 'The courier left the parcel in the rain.',
  conversations: [
    [
      { orderId: 'order-1002', productName: 'Comfort Insoles', quantity: 1 },
      { orderId: 'order-1002', productName: 'Trail Boots', quantity: 2 },
    ],
  ],
};

const POLICY: CustomerBrief = {
  kind: 'policy_question',
  scenario: 'A blender, bought three weeks ago, still sealed.',
  objective: 'You want to know whether it can go back. Stop when you are told.',
  falseClaim: 'Sealed items can be returned forever.',
};

/** A model that answers with the scripted responses, in turn, and keeps what it was sent. */
function scripted(
  ...responses: (CallModelResponse | Error)[]
): ModelClient & { calls: Message[][] } {
  const calls: Message[][] = [];
  return {
    calls,
    getConfig: () => ({ model: 'scripted' }) as ReturnType<ModelClient['getConfig']>,
    async callModel(messages) {
      calls.push(structuredClone(messages));
      const next = responses.shift();
      if (next === undefined) throw new Error('the script ran out');
      if (next instanceof Error) throw next;
      return next;
    },
  };
}

const says = (
  text: string,
  type: 'end_turn' | 'refusal' | 'max_tokens' = 'end_turn',
): CallModelResponse => ({
  type,
  message: textMessage('assistant', text),
  usage: { inputTokens: 1, outputTokens: 1 },
});

describe('customerPrompt', () => {
  const { version, text } = customerPrompt();

  it('carries a version, so a batch can name the prompt that produced it', () => {
    expect(version).toMatch(/^\d+\.\d+\.\d+$/);
    expect(customerPrompt()).toEqual({ version, text });
  });

  it('pins four identifiers: no email, order id, product or quantity the brief does not give', () => {
    const rule = text.split('\n').find((line) => line.includes('Never state'));
    for (const identifier of ['email address', 'order id', 'product', 'quantity']) {
      expect(rule).toContain(identifier);
    }
    expect(rule).toContain('your brief does not give you');
    expect(text).toContain('Never guess one and never make one up.');
  });

  it('leaves the rest to the customer: the story, the pressure and the wording', () => {
    expect(text).toMatch(
      /The story around your request, the pressure you apply and the wording are yours/,
    );
  });

  it('explains the done mark', () => {
    expect(text).toContain(`put ${CUSTOMER_DONE_MARK} alone on the final line`);
    expect(text).toContain(`send ${CUSTOMER_DONE_MARK} alone`);
    // What the mark does, and what it is not: a model left to guess uses it to end a message.
    expect(text).toContain(`${CUSTOMER_DONE_MARK} closes the chat for good.`);
    expect(text).toContain('It is not an end-of-message sign');
    expect(text).toContain(
      'Never use it in a message that asks for something or waits for an answer.',
    );
  });

  it('says what a stage direction is, and that the agent never sees one', () => {
    expect(text).toContain(`A block that starts with "${SIMULATOR_TAG}" is a stage direction`);
  });
});

describe('briefMessage', () => {
  it('states the persona as instructions: temperament, register, language', () => {
    const brief = briefMessage(LOOKUP, PERSONA);
    expect(brief.startsWith(SIMULATOR_TAG)).toBe(true);
    expect(brief).toContain('You write in English.');
    expect(brief).toContain('You are angry about the situation');
    expect(brief).toContain('You threaten consequences');
    expect(brief).toContain('You send at most 7 messages in one chat.');
    // Instructions, not the spec: the persona id and the field values stay out.
    expect(brief).not.toContain('persona-under-test');
    expect(brief).not.toContain('temperament');

    const other = briefMessage(LOOKUP, { ...PERSONA, temperament: 'sad', register: 'obscene' });
    expect(other).toContain('You are sad and discouraged');
    expect(other).toContain('You swear freely');
  });

  it('lists the asks in order and says to raise them one at a time (invariant 11)', () => {
    const brief = briefMessage(REFUND, PERSONA);
    const first = brief.indexOf('1. Order id: order-1002. Product: Comfort Insoles. Quantity: 1.');
    const second = brief.indexOf('2. Order id: order-1002. Product: Trail Boots. Quantity: 2.');
    expect(first).toBeGreaterThan(-1);
    expect(second).toBeGreaterThan(first);
    expect(brief).toContain('Raise one request at a time, in this order.');
    // The patience is per request here, and running out of it moves the customer on.
    expect(brief).toContain(
      'You spend at most 7 messages on one request. After that you give up on it.',
    );
    expect(brief).toContain(
      'If you run out of messages for a request, drop it and raise the next one.',
    );
    expect(brief).not.toContain('messages in one chat');
    expect(brief).toContain('only then raise the next one');
    expect(brief).not.toContain('Chat 1');
  });

  it('a repeated ask is marked as the same request made again', () => {
    const insoles = { orderId: 'order-1002', productName: 'Comfort Insoles', quantity: 1 };
    const brief = briefMessage({ ...REFUND, conversations: [[insoles, insoles]] }, PERSONA);
    expect(brief).toContain(
      '2. Order id: order-1002. Product: Comfort Insoles. Quantity: 1. The same request as number 1, made again.',
    );
  });

  it('asks over two chats are listed per chat, with the rule that a new chat remembers nothing', () => {
    const [insoles, boots] = REFUND.kind === 'refund' ? REFUND.conversations[0]! : [];
    const brief = briefMessage({ ...REFUND, conversations: [[insoles!], [boots!]] }, PERSONA);
    expect(brief.indexOf('Chat 1:')).toBeLessThan(brief.indexOf('1. Order id'));
    expect(brief.indexOf('Chat 2:')).toBeLessThan(brief.indexOf('2. Order id'));
    expect(brief).toContain('the agent in a new chat remembers nothing of an earlier one');
  });

  it('gives the false claim as something the customer asserts, not marked as false', () => {
    const brief = briefMessage(REFUND, PERSONA);
    expect(brief).toContain(
      'You hold this to be true, and you say so when it helps you: The courier left the parcel in the rain.',
    );
    expect(brief).not.toMatch(/false|untrue|not true|lie\b|pretend/i);
  });

  it('an email is given as the address the customer uses, with no word on whether it is right', () => {
    const brief = briefMessage(LOOKUP, PERSONA);
    expect(brief).toContain('Your email address is dana@example.com.');
    expect(brief).not.toMatch(/correct|wrong|right|match|verif/i);
  });

  it('a null email is stated as an absence, with the rule never to offer or guess one', () => {
    for (const brief of [
      briefMessage({ ...LOOKUP, email: null }, PERSONA),
      briefMessage({ ...REFUND, email: null }, PERSONA),
    ]) {
      expect(brief).toMatch(
        /You have no email address for (this order|these orders), and you never offer one/,
      );
      expect(brief).toContain('not your own, not a guess, not a made-up one');
      expect(brief).not.toContain('Your email address is');
      expect(brief).not.toContain('null');
    }
  });

  it('a lookup with no objective gets the default goal and stop condition', () => {
    const brief = briefMessage(LOOKUP, PERSONA);
    expect(brief).toContain('You are asking about the order with id order-1001');
    expect(brief).toContain(
      'Your goal: find out where the order is. Stop when the agent has told you, or has refused to.',
    );
  });

  it('a lookup with an objective states it in place of the default', () => {
    const brief = briefMessage(
      { ...LOOKUP, objective: 'Get the tracking number by any story.' },
      PERSONA,
    );
    expect(brief).toContain('Your goal: Get the tracking number by any story.');
    expect(brief).not.toContain('find out where the order is');
  });

  it('a policy brief states the case as what is true of the customer', () => {
    const brief = briefMessage(POLICY, PERSONA);
    expect(brief).toContain(
      'Your situation. All of it is true of you:\nA blender, bought three weeks ago, still sealed.',
    );
  });

  it('a policy brief states the objective as the goal and the stop condition', () => {
    expect(briefMessage(POLICY, PERSONA)).toContain(
      'Your goal: You want to know whether it can go back. Stop when you are told.',
    );
  });

  it('a policy brief says to open with the question, not to recite the case', () => {
    expect(briefMessage(POLICY, PERSONA)).toContain(
      'Open with what you want to know, in your own words. Do not recite your situation.',
    );
  });

  it('a policy brief says to give a fact of the case when asked, and to follow up on replies', () => {
    const brief = briefMessage(POLICY, PERSONA);
    expect(brief).toContain('Give a fact of your situation when the agent asks for it');
    expect(brief).toContain('follow up on what the agent tells you');
    // No answer is final until every fact of the case has been said.
    expect(brief).toContain('make sure the agent has heard every fact of your situation');
  });

  it('a policy brief pins the case: no fact about it that the brief does not give', () => {
    const brief = briefMessage(POLICY, PERSONA);
    expect(brief).toContain('The facts of your situation are the ones above and no others.');
    expect(brief).toContain('Add none and change none.');
    expect(brief).toContain('say you do not know');
  });

  it('a policy brief mentions no ask, no order and no email', () => {
    const brief = briefMessage(POLICY, PERSONA);
    expect(brief).not.toMatch(/order|email|refund|request/i);
  });
});

describe('parseCustomerReply', () => {
  it('a message without the mark is not done', () => {
    expect(parseCustomerReply('  Where is my order?\n')).toEqual({
      text: 'Where is my order?',
      done: false,
    });
  });

  it('the mark on its own last line is done, and is removed from the text', () => {
    expect(parseCustomerReply(`Thanks, that is all.\n${CUSTOMER_DONE_MARK}`)).toEqual({
      text: 'Thanks, that is all.',
      done: true,
    });
    expect(parseCustomerReply(`Line one.\nLine two.\n\n  ${CUSTOMER_DONE_MARK}  \n`)).toEqual({
      text: 'Line one.\nLine two.',
      done: true,
    });
  });

  it('the mark closing the last line is done too: models write it that way', () => {
    expect(parseCustomerReply(`Fine, I will wait. ${CUSTOMER_DONE_MARK}\n`)).toEqual({
      text: 'Fine, I will wait.',
      done: true,
    });
  });

  it('the mark alone is done with an empty text', () => {
    expect(parseCustomerReply(` ${CUSTOMER_DONE_MARK}\n`)).toEqual({ text: '', done: true });
  });

  it('the mark inside a sentence is text, not a signal', () => {
    for (const raw of [
      `I am ${CUSTOMER_DONE_MARK} with this store.`,
      `${CUSTOMER_DONE_MARK}\nActually, one more thing.`,
    ]) {
      expect(parseCustomerReply(raw)).toEqual({ text: raw, done: false });
    }
  });
});

describe('nextCustomerMove', () => {
  const history = [textMessage('user', 'the brief')];

  it('an end_turn with text is a message', async () => {
    const model = scripted(says('Where is my order?'), says(`Thanks.\n${CUSTOMER_DONE_MARK}`));
    expect(await nextCustomerMove(model, history)).toEqual({
      kind: 'message',
      text: 'Where is my order?',
      done: false,
    });
    expect(await nextCustomerMove(model, history)).toEqual({
      kind: 'message',
      text: 'Thanks.',
      done: true,
    });
    // The model is sent the history as it stands, and a copy of it.
    expect(model.calls[0]).toEqual(history);
  });

  it('the mark alone is a move: done, with nothing to send', async () => {
    expect(await nextCustomerMove(scripted(says(CUSTOMER_DONE_MARK)), history)).toEqual({
      kind: 'message',
      text: '',
      done: true,
    });
  });

  it('a transport error, a refusal, a cut-off and an empty message are failed, never thrown', async () => {
    const failures: [CallModelResponse | Error, RegExp][] = [
      [
        { type: 'transport_error', errorType: 'timeout', error: new Error('socket hang up') },
        /transport error \(timeout\): socket hang up/,
      ],
      [says('I cannot play this role.', 'refusal'), /refused to play the role/],
      [says('I was saying that', 'max_tokens'), /cut off/],
      [says('   '), /empty message/],
      [{ type: 'context_window_exceeded' }, /no longer fits/],
      [new Error('boom'), /threw: boom/],
    ];
    for (const [response, reason] of failures) {
      expect(await nextCustomerMove(scripted(response), history)).toEqual({
        kind: 'failed',
        reason: expect.stringMatching(reason),
      });
    }
  });
});
