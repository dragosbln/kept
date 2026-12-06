// The declared refund decisions against the engine with no fault on. The
// key stays hand-written (invariant 8): this test only reports. A
// disagreement means the declared answer or the engine is wrong, and
// reading the rules decides which; the test never rewrites a scenario.
//
// Bodies land after the skeleton review. The replay is the tool layer's
// own path: the real registry over the demo backend, the in-memory ledger
// and the policy engine. The scenario's email goes through verify_identity
// for each asked order, then each ask is executed in order.

import { describe, it } from 'vitest';

describe('refund scenarios agree with the unfaulted engine', () => {
  it.todo('every ask of every refund scenario gets its declared outcome, reason and caps');
  it.todo('the replay runs with no fault toggle and the default policy');
  it.todo('prior refunds are in the ledger before the first ask');
  it.todo(
    'the backend fault is replayed: a failed settlement frees the cap, an unknown one keeps it',
  );
  it.todo('an ask declared refuse fails at the identity gate and opens no ledger record');
  it.todo('a null email verifies nothing: every ask of the scenario fails at the gate');
  it.todo('a refused ask between two others leaves the cap arithmetic of the later one unchanged');
  it.todo('a disagreement names the scenario, the ask, the declared decision and the engine one');
});
