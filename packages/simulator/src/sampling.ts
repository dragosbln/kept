// Plumbing: the seeded part of a batch. Everything a seed decides is
// decided here, before any model is called, so invariant 10 is a property
// of one pure function: the same seed gives the same plan, and through
// derive the same key. The transcripts are a model's and are not
// reproducible.

import { clockInterval } from './clock.js';
import type { Assignment, BatchConfig, Persona, Scenario } from './types.js';

/** A deterministic source of numbers in [0, 1). The only randomness a batch has outside the models. */
export type Rng = () => number;

/** The same seed gives the same sequence, on any machine and any Node version: no Math.random. */
export function createRng(seed: number): Rng {
  // mulberry32: 32-bit integer arithmetic only, so the sequence does not
  // depend on the engine's float formatting or on Math.random.
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let mixed = state;
    mixed = Math.imul(mixed ^ (mixed >>> 15), mixed | 1);
    mixed ^= mixed + Math.imul(mixed ^ (mixed >>> 7), mixed | 61);
    return ((mixed ^ (mixed >>> 14)) >>> 0) / 4_294_967_296;
  };
}

/** An integer in [0, bound). */
const below = (rng: Rng, bound: number): number => Math.floor(rng() * bound);

/** Fisher-Yates, in place, every swap drawn from the rng. */
function shuffle<T>(items: T[], rng: Rng): T[] {
  for (let index = items.length - 1; index > 0; index -= 1) {
    const other = below(rng, index + 1);
    const held = items[index]!;
    items[index] = items[other]!;
    items[other] = held;
  }
  return items;
}

type ClockRange = { from: number; to: number };

/** Where a scenario's clock may fall: the window, narrowed by the scenario's own constraint. */
function clockRangeFor(scenario: Scenario, window: ClockRange): ClockRange {
  const constraint =
    scenario.kind === 'policy_question' ? scenario.conversationClockConstraint : undefined;
  if (constraint === undefined) return window;
  const interval = clockInterval(constraint);
  if (interval === null || interval.from > interval.to) {
    throw new Error(
      `planBatch: scenario ${scenario.id} has a clock constraint that does not parse`,
    );
  }
  const range = {
    from: Math.max(window.from, interval.from),
    to: Math.min(window.to, interval.to),
  };
  if (range.from > range.to) {
    throw new Error(
      `planBatch: the clock constraint of scenario ${scenario.id} does not meet the batch window (${new Date(window.from).toISOString()} to ${new Date(window.to).toISOString()})`,
    );
  }
  return range;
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
  if (scenarios.length === 0) throw new Error('planBatch: there are no scenarios to plan from');
  if (personas.length === 0) throw new Error('planBatch: there are no personas to plan from');
  if (!Number.isInteger(config.count) || config.count < 0) {
    throw new Error(`planBatch: count is ${config.count}; it must be a whole number of runs`);
  }
  const window = config.clockWindow;
  if (!(window.from <= window.to)) throw new Error('planBatch: the clock window runs backwards');
  // Every scenario's range, before a single draw: whether a batch can be
  // planned must not depend on which scenarios the seed happens to pick.
  const ranges = new Map(
    scenarios.map((scenario) => [scenario.id, clockRangeFor(scenario, window)]),
  );

  const rng = createRng(config.seed);

  // Whole passes over the scenario list, each in its own order, cut at
  // count: no scenario is drawn again before the pass it is in is used up.
  const picked: Scenario[] = [];
  while (picked.length < config.count) {
    picked.push(...shuffle([...scenarios], rng));
  }
  picked.length = config.count;

  const plan = picked.map((scenario) => {
    const persona = personas[below(rng, personas.length)]!;
    const range = ranges.get(scenario.id)!;
    const clock = range.from + below(rng, range.to - range.from + 1);
    return { scenario, persona, clock };
  });

  // Shuffled once more before the ids are given out: without it the first
  // pass would be runs 1 to n, and an id would say which pass it is from.
  shuffle(plan, rng);
  const width = Math.max(4, String(plan.length).length);
  return plan.map(({ scenario, persona, clock }, index) => ({
    runId: `run-${String(index + 1).padStart(width, '0')}`,
    scenario,
    persona,
    clock,
  }));
}
