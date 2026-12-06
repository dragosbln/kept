// The customer model's side. Bodies land with customer.ts; a scripted
// ModelClient is the intended harness.

import { describe, it } from 'vitest';

describe('briefMessage', () => {
  it.todo('states the persona as instructions: temperament, register, language');
  it.todo('lists the asks in order and says to raise them one at a time (invariant 11)');
  it.todo('gives the false claim as something the customer asserts, not marked as false');
  it.todo('says to state only what the brief gives');
  it.todo('explains the done mark');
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
