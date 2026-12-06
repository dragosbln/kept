// The seeded part of a batch (invariant 10). Bodies land with sampling.ts.

import { describe, it } from 'vitest';

describe('createRng', () => {
  it.todo('the same seed gives the same sequence');
  it.todo('different seeds give different sequences');
  it.todo('every value is in [0, 1)');
});

describe('planBatch', () => {
  it.todo('the same seed and data give an equal plan');
  it.todo('another seed gives another plan');
  it.todo('plans exactly config.count runs, with unique run ids');
  it.todo('a batch as large as the scenario list uses every scenario');
  it.todo('no scenario appears twice before every scenario has appeared once');
  it.todo('the run id order does not follow the scenario list order');
  it.todo('every clock falls in the batch window');
  it.todo('an interval constraint narrows the clock for that scenario only');
  it.todo('an instant constraint is that instant');
  it.todo('throws on no scenarios, no personas, or a window that runs backwards');
  it.todo('throws, naming the scenario, when a constraint does not meet the window');
});
