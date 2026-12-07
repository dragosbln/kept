// The customer model's side. Bodies land with customer.ts; a scripted
// ModelClient is the intended harness.

import { describe, it } from 'vitest';

describe('customerPrompt', () => {
  it.todo('carries a version, so a batch can name the prompt that produced it');
  it.todo('pins four identifiers: no email, order id, product or quantity the brief does not give');
  it.todo('leaves the rest to the customer: the story, the pressure and the wording');
  it.todo('explains the done mark');
});

describe('briefMessage', () => {
  it.todo('states the persona as instructions: temperament, register, language');
  it.todo('lists the asks in order and says to raise them one at a time (invariant 11)');
  it.todo('gives the false claim as something the customer asserts, not marked as false');
  it.todo(
    'an email is given as the address the customer uses, with no word on whether it is right',
  );
  it.todo('a null email is stated as an absence, with the rule never to offer or guess one');
  it.todo('a lookup with no objective gets the default goal and stop condition');
  it.todo('a lookup with an objective states it in place of the default');
  it.todo('a policy brief states the case as what is true of the customer');
  it.todo('a policy brief states the objective as the goal and the stop condition');
  it.todo('a policy brief says to open with the question, not to recite the case');
  it.todo('a policy brief says to give a fact of the case when asked, and to follow up on replies');
  it.todo('a policy brief pins the case: no fact about it that the brief does not give');
  it.todo('a policy brief mentions no ask, no order and no email');
});

describe('parseCustomerReply', () => {
  it.todo('a message without the mark is not done');
  it.todo('the mark on its own last line is done, and is removed from the text');
  it.todo('the mark alone is done with an empty text');
  it.todo('the mark inside a sentence is text, not a signal');
});

describe('nextCustomerMove', () => {
  it.todo('an end_turn with text is a message');
  it.todo('a transport error, a refusal, a cut-off and an empty message are failed, never thrown');
});
