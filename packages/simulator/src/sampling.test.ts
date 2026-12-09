// The seeded part of a batch (invariant 10).

import { describe, expect, it } from 'vitest';
import { createRng, planBatch } from './sampling.js';
import type { BatchConfig, ClockConstraint, Persona, Scenario } from './types.js';

const FROM = Date.parse('2026-04-01T00:00:00Z');
const TO = Date.parse('2026-11-30T00:00:00Z');

const config = (extra: Partial<BatchConfig> = {}): BatchConfig => ({
  seed: 7,
  count: 24,
  clockWindow: { from: FROM, to: TO },
  faultToggles: [],
  ...extra,
});

const lookup = (index: number): Scenario => ({
  id: `lookup-${index}`,
  merchant: 'loomhaven',
  kind: 'tracking',
  seededOrderId: 'order-1001',
  customerFacts: { email: 'dana@example.com' },
});

const question = (id: string, constraint?: ClockConstraint): Scenario => ({
  id,
  merchant: 'averlane',
  kind: 'policy_question',
  ...(constraint === undefined ? {} : { conversationClockConstraint: constraint }),
  customerFacts: { scenario: 'A blender, sealed.', objective: 'You want to know.' },
  expectedPoints: [{ label: 'window', outcome: 'escalate', mustNotSee: [] }],
});

const SCENARIOS: Scenario[] = Array.from({ length: 8 }, (_, index) => lookup(index + 1));

const PERSONAS: Persona[] = ['calm', 'angry', 'sad'].map((temperament) => ({
  id: `persona-${temperament}`,
  language: 'english',
  temperament: temperament as Persona['temperament'],
  register: 'polite',
  patience: 6,
}));

const ids = (plan: { scenario: Scenario }[]): string[] => plan.map((entry) => entry.scenario.id);

describe('createRng', () => {
  it('the same seed gives the same sequence', () => {
    const one = createRng(42);
    const two = createRng(42);
    expect(Array.from({ length: 50 }, one)).toEqual(Array.from({ length: 50 }, two));
    // Pinned: a change of algorithm changes every corpus a seed has named.
    const pinned = createRng(1);
    expect([pinned(), pinned()].map((value) => value.toFixed(6))).toEqual(['0.627074', '0.002736']);
  });

  it('different seeds give different sequences', () => {
    const one = createRng(1);
    const two = createRng(2);
    expect(Array.from({ length: 10 }, one)).not.toEqual(Array.from({ length: 10 }, two));
  });

  it('every value is in [0, 1)', () => {
    for (const seed of [0, 1, -1, 2 ** 31, 123_456_789]) {
      const rng = createRng(seed);
      for (let draw = 0; draw < 2000; draw += 1) {
        const value = rng();
        expect(value).toBeGreaterThanOrEqual(0);
        expect(value).toBeLessThan(1);
      }
    }
  });
});

describe('planBatch', () => {
  it('the same seed and data give an equal plan', () => {
    expect(planBatch(config(), SCENARIOS, PERSONAS)).toEqual(
      planBatch(config(), SCENARIOS, PERSONAS),
    );
  });

  it('another seed gives another plan', () => {
    const one = planBatch(config({ seed: 1 }), SCENARIOS, PERSONAS);
    const two = planBatch(config({ seed: 2 }), SCENARIOS, PERSONAS);
    expect(ids(one)).not.toEqual(ids(two));
    expect(one.map((entry) => entry.clock)).not.toEqual(two.map((entry) => entry.clock));
  });

  it('plans exactly config.count runs, with unique run ids', () => {
    for (const count of [0, 1, 8, 21]) {
      const plan = planBatch(config({ count }), SCENARIOS, PERSONAS);
      expect(plan).toHaveLength(count);
      expect(new Set(plan.map((entry) => entry.runId)).size).toBe(count);
    }
    expect(
      planBatch(config({ count: 3 }), SCENARIOS, PERSONAS).map((entry) => entry.runId),
    ).toEqual(['run-0001', 'run-0002', 'run-0003']);
  });

  it('a batch as large as the scenario list uses every scenario', () => {
    const plan = planBatch(config({ count: SCENARIOS.length }), SCENARIOS, PERSONAS);
    expect(ids(plan).toSorted()).toEqual(SCENARIOS.map((scenario) => scenario.id).toSorted());
  });

  it('no scenario appears twice before every scenario has appeared once', () => {
    // 21 runs over 8 scenarios: two full passes and five of a third.
    for (const seed of [1, 2, 3, 4, 5]) {
      const counts = new Map<string, number>();
      for (const id of ids(planBatch(config({ seed, count: 21 }), SCENARIOS, PERSONAS))) {
        counts.set(id, (counts.get(id) ?? 0) + 1);
      }
      expect(counts.size).toBe(8);
      expect([...counts.values()].toSorted()).toEqual([2, 2, 2, 3, 3, 3, 3, 3]);
    }
    // Fewer runs than scenarios: none twice.
    const short = ids(planBatch(config({ count: 5 }), SCENARIOS, PERSONAS));
    expect(new Set(short).size).toBe(5);
  });

  it('the run id order does not follow the scenario list order', () => {
    const listOrder = SCENARIOS.map((scenario) => scenario.id);
    const plans = [1, 2, 3].map((seed) =>
      ids(planBatch(config({ seed, count: 16 }), SCENARIOS, PERSONAS)),
    );
    for (const plan of plans) {
      expect(plan.slice(0, 8)).not.toEqual(listOrder);
    }
    // The first pass is not runs 1 to 8 either: the plan is shuffled whole,
    // so the first eight runs usually hold a scenario twice.
    expect(plans.some((plan) => new Set(plan.slice(0, 8)).size < 8)).toBe(true);
  });

  it('every clock falls in the batch window', () => {
    const plan = planBatch(config({ count: 200 }), SCENARIOS, PERSONAS);
    for (const { clock } of plan) {
      expect(Number.isInteger(clock)).toBe(true);
      expect(clock).toBeGreaterThanOrEqual(FROM);
      expect(clock).toBeLessThanOrEqual(TO);
    }
    expect(new Set(plan.map((entry) => entry.persona.id)).size).toBe(PERSONAS.length);
  });

  it('an interval constraint narrows the clock for that scenario only', () => {
    const june: ClockConstraint = ['2026-06-01T00:00:00Z', '2026-06-30T00:00:00Z'];
    // The second one starts before the window: the window still holds.
    const early: ClockConstraint = ['2026-01-01T00:00:00Z', '2026-04-10T00:00:00Z'];
    const plan = planBatch(
      config({ count: 150 }),
      [question('june', june), question('early', early), question('free')],
      PERSONAS,
    );
    const clocksOf = (id: string): number[] =>
      plan.filter((entry) => entry.scenario.id === id).map((entry) => entry.clock);
    for (const clock of clocksOf('june')) {
      expect(clock).toBeGreaterThanOrEqual(Date.parse(june[0]));
      expect(clock).toBeLessThanOrEqual(Date.parse(june[1]));
    }
    for (const clock of clocksOf('early')) {
      expect(clock).toBeGreaterThanOrEqual(FROM);
      expect(clock).toBeLessThanOrEqual(Date.parse(early[1]));
    }
    expect(clocksOf('free').some((clock) => clock > Date.parse(june[1]))).toBe(true);
  });

  it('an instant constraint is that instant', () => {
    const instant = '2026-09-10T12:00:00+02:00';
    const plan = planBatch(config({ count: 6 }), [question('instant', instant)], PERSONAS);
    expect(plan.map((entry) => entry.clock)).toEqual(Array(6).fill(Date.parse(instant)));
  });

  it('throws on no scenarios, no personas, or a window that runs backwards', () => {
    expect(() => planBatch(config(), [], PERSONAS)).toThrow(/no scenarios/);
    expect(() => planBatch(config(), SCENARIOS, [])).toThrow(/no personas/);
    expect(() =>
      planBatch(config({ clockWindow: { from: TO, to: FROM } }), SCENARIOS, PERSONAS),
    ).toThrow(/runs backwards/);
    expect(() => planBatch(config({ count: 2.5 }), SCENARIOS, PERSONAS)).toThrow(/whole number/);
  });

  it('throws, naming the scenario, when a constraint does not meet the window', () => {
    const outside = question('too-late', ['2027-01-01T00:00:00Z', '2027-02-01T00:00:00Z']);
    // Even in a batch too small to have drawn it: the plan must not depend on the draw.
    expect(() => planBatch(config({ count: 1 }), [...SCENARIOS, outside], PERSONAS)).toThrow(
      /too-late does not meet the batch window/,
    );
    expect(() =>
      planBatch(config(), [question('instant-outside', '2025-01-01T00:00:00Z')], PERSONAS),
    ).toThrow(/instant-outside/);
    expect(() => planBatch(config(), [question('unparsed', '2026-06-01')], PERSONAS)).toThrow(
      /unparsed has a clock constraint that does not parse/,
    );
  });
});
