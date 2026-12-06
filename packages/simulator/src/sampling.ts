// Plumbing: the seeded part of a batch. Everything a seed decides is
// decided here, before any model is called, so invariant 10 is a property
// of one pure function: the same seed gives the same plan, and through
// derive the same key. The transcripts are a model's and are not
// reproducible.

import { plumbingPending } from './pending.js';
import type { Assignment, BatchConfig, Persona, Scenario } from './types.js';

/** A deterministic source of numbers in [0, 1). The only randomness a batch has outside the models. */
export type Rng = () => number;

/** The same seed gives the same sequence, on any machine and any Node version: no Math.random. */
export function createRng(seed: number): Rng {
  return plumbingPending(`createRng(${seed})`);
}

/**
 * The batch, planned: `config.count` runs, each a scenario, a persona and
 * a clock.
 *
 * - every scenario appears once before any appears twice, so a batch at
 *   least as large as the scenario list covers all of it;
 * - the persona is drawn uniformly, per run;
 * - the clock is drawn uniformly from the batch window. A policy scenario
 *   with a constraint draws from the window and the constraint together,
 *   and an instant is that instant;
 * - the plan is shuffled before the run ids are given out, so an id says
 *   nothing about the scenario behind it.
 *
 * Throws, naming the cause: no scenarios, no personas, a window that runs
 * backwards, a constraint that does not meet the window.
 */
export function planBatch(
  config: BatchConfig,
  scenarios: readonly Scenario[],
  personas: readonly Persona[],
): Assignment[] {
  return plumbingPending(
    `planBatch(seed ${config.seed}, ${config.count} run(s), ${scenarios.length} scenario(s), ${personas.length} persona(s))`,
  );
}
