// The two projections: what each audience is not given. Bodies land with
// project.ts.

import { describe, it } from 'vitest';

describe('toDeriveScenario', () => {
  it.todo('drops the false claim, the objective and the prior refunds');
  it.todo('keeps the email, the asks with their declared decisions, and the backend fault');
  it.todo('a policy question passes through unchanged');
});

describe('toCustomerBrief (invariant 1)', () => {
  it.todo('carries no scenario id and no merchant');
  it.todo('carries no declared decision, clause, figure or must-not-see');
  it.todo('carries no prior refund and no backend fault');
  it.todo('names each asked line by its product name, from the orders');
  it.todo('groups the asks per conversation, in ask order; no ordinal means conversation 1');
  it.todo('carries the false claim and the objective as written');
  it.todo('serialized, a refund brief contains none of the scenario answer fields');
});
