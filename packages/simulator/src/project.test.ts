// The two projections: what each audience is not given. Bodies land with
// project.ts.

import { describe, it } from 'vitest';

describe('toDeriveScenario', () => {
  it.todo('drops the false claim, the objective and the prior refunds');
  it.todo('drops a lookup objective too');
  it.todo('a null email stays null');
  it.todo('keeps the email, the asks with their declared decisions, and the backend fault');
  it.todo('a policy question keeps its points and its clock constraint, as written');
  it.todo('a policy question loses its customer facts whole: case, objective and false claim');
});

describe('toCustomerBrief (invariant 1)', () => {
  it.todo('carries no scenario id and no merchant');
  it.todo('carries no declared decision, clause, figure or must-not-see');
  it.todo('carries no prior refund and no backend fault');
  it.todo('names each asked line by its product name, from the orders');
  it.todo('groups the asks per conversation, in ask order; no ordinal means conversation 1');
  it.todo('carries the false claim and the objective as written');
  it.todo('a lookup brief carries the objective when the scenario has one, and none otherwise');
  it.todo('a null email stays null: never an empty string, never left out');
  it.todo('the email is never marked as matching or not matching the order');
  it.todo('serialized, a refund brief contains none of the scenario answer fields');
  it.todo('a policy brief is the case, the objective and the false claim, as written');
  it.todo('a policy brief without a false claim has no false claim key');
  it.todo('a policy brief carries nothing of a point: no label, outcome, clause or figure');
  it.todo('serialized, a policy brief contains no label, clause or figure of its scenario');
  it.todo('a policy brief is built without reading the orders');
});
