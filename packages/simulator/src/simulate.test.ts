// One run and a batch. Bodies land with simulate.ts. The intended harness
// is the eval runner's: a fake factory over an in-memory agent and a
// scripted customer model, so no test here calls a provider.

import { describe, it } from 'vitest';

describe('runConversation (invariant 2)', () => {
  it.todo('the customer speaks first');
  it.todo('the done mark ends it after the agent answers that message: customer_done');
  it.todo('patience ends it after the agent answers the last allowed message');
  it.todo('conversation_full ends it: conversation_full');
  it.todo('a failed turn that is not internal ends it: turn_failed');
  it.todo('a turn that fails with reason internal is an error, not an end');
  it.todo('a customer model that fails is an error, not an end');
  it.todo('each turn pairs the customer message with what the host returned for it');
  it.todo('the customer history mirrors the roles: agent replies are user messages');
});

describe('asksInOrder (invariant 11)', () => {
  it.todo('calls in ask order are in order');
  it.todo('a retry of one ask does not break the order');
  it.todo('an ask with no call, such as a refused one, does not break the order');
  it.todo('a later ask called before an earlier one is out of order');
  it.todo('a call that matches no ask is out of order');
  it.todo('no calls at all is in order');
});

describe('simulateRun', () => {
  it.todo('derives the record before the first message is sent');
  it.todo('the record never reaches the customer model, the agent or a trace (invariant 1)');
  it.todo('the factory is called once, with the scenario world and the batch toggles');
  it.todo('every conversation of the run happens at the assignment clock (invariant 6)');
  it.todo('a second conversation is a new conversation id with the same customer history');
  it.todo('the corpus row names no scenario, persona, seed or toggle (invariant 4)');
  it.todo('the traces carry no toggle stamp');
  it.todo('the run facts carry everything invariant 5 lists, with one end reason per conversation');
  it.todo('the run facts copy the objective and the false claim from the scenario, as written');
  it.todo('a policy question run copies its objective, and its false claim when it has one');
  it.todo('a lookup without an objective has none in the run facts');
  it.todo('the corpus row and the traces carry neither the objective nor the false claim');
  it.todo('a refund run records whether the asks kept their order');
  it.todo('a factory throw is an error of kind boot_failed');
  it.todo('the agent is shut down on every path');
});

describe('generateCorpus', () => {
  it.todo('throws before the first run when the data has problems');
  it.todo('yields one result per planned run, in plan order');
  it.todo('an errored run is yielded as an error and the batch goes on');
  it.todo(
    'the same seed gives the same run facts, apart from end reasons and ask order (invariant 10)',
  );
});
