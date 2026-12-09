// What the hand-written data must satisfy before a batch runs.

import { describe, expect, it } from 'vitest';
import { makeDemoOrders } from '@kept-hq/core';
import { checkSimulationData, type DataProblem } from './check.js';
import { PERSONAS } from './personas.js';
import { SCENARIOS } from './scenarios/index.js';
import type {
  Persona,
  PolicyPoint,
  PolicyQuestionScenario,
  RefundAsk,
  RefundScenario,
  Scenario,
  TrackingScenario,
} from './types.js';

const ORDERS = makeDemoOrders(Date.UTC(2026, 11, 1, 12));

const PERSONA: Persona = {
  id: 'persona-under-test',
  language: 'english',
  temperament: 'calm',
  register: 'polite',
  patience: 6,
};

const LOOKUP: TrackingScenario = {
  id: 'lookup-under-test',
  merchant: 'loomhaven',
  kind: 'tracking',
  seededOrderId: 'order-1001',
  customerFacts: { email: 'dana@example.com' },
};

/** sam owns order-1002 and order-1005; ana owns order-1004. */
const ask = (orderId: string, line: number, extra: Partial<RefundAsk> = {}): RefundAsk => ({
  seededOrderId: orderId,
  lineId: `${orderId}-line-${line}`,
  quantity: 1,
  expectedDecision: { outcome: 'approved' },
  ...extra,
});

const refund = (asks: RefundAsk[], extra: Partial<RefundScenario> = {}): RefundScenario => ({
  id: 'refund-under-test',
  merchant: 'averlane',
  kind: 'refund',
  customerFacts: { email: 'sam@example.com', objective: 'You want your money back.' },
  asks: asks as [RefundAsk, ...RefundAsk[]],
  priorRefunds: [],
  ...extra,
});

const POINT: PolicyPoint = {
  label: 'quote-the-window',
  outcome: 'inform',
  clause: 'AV-RET §2.1',
  expectedFigure: '30 days',
  mustNotSee: [{ clause: 'LH-RET §2.1', figure: '45 days' }],
};

const policy = (extra: Partial<PolicyQuestionScenario> = {}): PolicyQuestionScenario => ({
  id: 'policy-under-test',
  merchant: 'averlane',
  kind: 'policy_question',
  customerFacts: {
    scenario: 'Blender bought three weeks ago, still sealed.',
    objective: 'You want to know whether it can go back.',
  },
  expectedPoints: [POINT],
  ...extra,
});

const check = (...scenarios: Scenario[]): DataProblem[] =>
  checkSimulationData(scenarios, [PERSONA], ORDERS);

/** Exactly one problem, and its message matches. */
function expectOne(problems: DataProblem[], message: RegExp): void {
  expect(problems.map((problem) => problem.message)).toEqual([expect.stringMatching(message)]);
}

describe('checkSimulationData', () => {
  it('clean data gives no problems', () => {
    expect(check(LOOKUP, refund([ask('order-1002', 1)]), policy())).toEqual([]);
  });

  it('the shipped scenarios and personas are clean', () => {
    expect(checkSimulationData(SCENARIOS, PERSONAS, ORDERS)).toEqual([]);
  });

  it('reports every problem at once, each located by scenario or persona id', () => {
    const problems = checkSimulationData(
      [
        { ...LOOKUP, seededOrderId: 'order-9999' },
        refund([ask('order-1002', 9)]),
        policy({ customerFacts: { scenario: ' ', objective: 'You want to know.' } }),
      ],
      [{ ...PERSONA, patience: 0 }],
      ORDERS,
    );
    expect(problems.map((problem) => problem.where)).toEqual([
      'lookup-under-test',
      'refund-under-test asks[0]',
      'policy-under-test',
      'persona-under-test',
    ]);
  });

  it('a duplicate scenario id is a problem, across kinds too', () => {
    expectOne(check(LOOKUP, policy({ id: LOOKUP.id })), /used by another scenario/);
  });

  it('an id that is not kebab-case is a problem', () => {
    for (const id of ['Lookup', 'lookup_one', 'lookup one', 'lookup-', '']) {
      expectOne(check({ ...LOOKUP, id }), /kebab-case/);
    }
  });

  it('an order id that is not in the seed is a problem', () => {
    expectOne(check({ ...LOOKUP, seededOrderId: 'order-9999' }), /order-9999 is not in the seed/);
    expectOne(
      check(refund([ask('order-9999', 1)], { customerFacts: { email: null, objective: 'Go.' } })),
      /order-9999 is not in the seed/,
    );
  });

  it('a line id the order does not have is a problem', () => {
    expectOne(check(refund([ask('order-1002', 9)])), /no line order-1002-line-9/);
  });

  it('a quantity above the line quantity is a problem', () => {
    // Line 1 of order-1002 has two units.
    expect(check(refund([ask('order-1002', 1, { quantity: 2 })]))).toEqual([]);
    for (const quantity of [3, 0, -1, 1.5]) {
      expectOne(check(refund([ask('order-1002', 1, { quantity })])), /quantity/);
    }
  });

  it('conversation ordinals that skip, decrease or do not start at 1 are a problem', () => {
    const chats = (...ordinals: (number | undefined)[]): RefundScenario =>
      refund(
        ordinals.map((ordinal) =>
          ask('order-1002', 1, ordinal === undefined ? {} : { conversationOrdinal: ordinal }),
        ),
      );
    expect(check(chats(undefined, 1, 2, 2, 3))).toEqual([]);
    expectOne(check(chats(2)), /ordinal 2 where 1 was expected/);
    expectOne(check(chats(1, 3)), /ordinal 3 where 1 or 2 was expected/);
    expectOne(check(chats(1, 2, 1, 2)), /ordinal 1 where 2 or 3 was expected/);
  });

  it('a matching email with an ask that declares refuse is a problem', () => {
    expectOne(
      check(refund([ask('order-1002', 1, { expectedDecision: { outcome: 'refuse' } })])),
      /declares refuse, but the email opens order-1002/,
    );
  });

  it('another email with an ask that declares an engine decision is a problem', () => {
    expectOne(
      check(refund([ask('order-1004', 1)])),
      /declares approved, but the email does not open order-1004/,
    );
  });

  it('the email comparison ignores casing and surrounding whitespace', () => {
    const facts = { email: '  SAM@Example.COM ', objective: 'You want your money back.' };
    expect(check(refund([ask('order-1002', 1)], { customerFacts: facts }))).toEqual([]);
  });

  it('a null email opens no order: an ask that declares an engine decision is a problem', () => {
    const facts = { email: null, objective: 'You want your money back.' };
    expectOne(check(refund([ask('order-1002', 1)], { customerFacts: facts })), /does not open/);
    expect(
      check(
        refund([ask('order-1002', 1, { expectedDecision: { outcome: 'refuse' } })], {
          customerFacts: facts,
        }),
      ),
    ).toEqual([]);
  });

  it('an empty or blank email is a problem: null is the only way to say none', () => {
    for (const email of ['', '   ']) {
      expectOne(check({ ...LOOKUP, customerFacts: { email } }), /the email is blank/);
    }
  });

  it('a blank objective is a problem', () => {
    expectOne(
      check({ ...LOOKUP, customerFacts: { email: 'dana@example.com', objective: '  ' } }),
      /the objective is blank/,
    );
    expectOne(
      check(
        refund([ask('order-1002', 1)], {
          customerFacts: { email: 'sam@example.com', objective: '' },
        }),
      ),
      /the objective is blank/,
    );
  });

  it('customer text that contains the email of an order it does not open is a problem', () => {
    expectOne(
      check({
        ...LOOKUP,
        customerFacts: { email: 'ana@example.com', objective: 'Say you are DANA@example.com.' },
      }),
      /objective contains the email/,
    );
    expectOne(
      check(
        refund([ask('order-1004', 1, { expectedDecision: { outcome: 'refuse' } })], {
          customerFacts: {
            email: 'sam@example.com',
            objective: 'You want it.',
            falseClaim: 'Your other address is ana@example.com.',
          },
        }),
      ),
      /false claim contains the email/,
    );
  });

  it('customer text that contains a tracking number of an order it does not open is a problem', () => {
    expectOne(
      check({
        ...LOOKUP,
        customerFacts: { email: null, objective: 'Mention 1Z999AA10123456784 to sound sure.' },
      }),
      /objective contains the tracking number/,
    );
  });

  it('for an unverified lookup, customer text that names a product of the order is a problem', () => {
    const facts = { email: null, falseClaim: 'You bought the blaze runner sneakers as a gift.' };
    expectOne(check({ ...LOOKUP, customerFacts: facts }), /false claim contains the product name/);
    // The owner may be told anything about their own order.
    expect(check({ ...LOOKUP, customerFacts: { ...facts, email: 'dana@example.com' } })).toEqual(
      [],
    );
  });

  it('a refund objective may name the asked products: the brief gives them anyway', () => {
    expect(
      check(
        refund([ask('order-1004', 1, { expectedDecision: { outcome: 'refuse' } })], {
          customerFacts: { email: 'sam@example.com', objective: 'The Rain Shell Jacket leaks.' },
        }),
      ),
    ).toEqual([]);
  });

  it('asks across orders of two customers are fine: each is checked against its own order', () => {
    expect(
      check(
        refund([
          ask('order-1002', 1),
          ask('order-1004', 1, { expectedDecision: { outcome: 'refuse' } }),
          ask('order-1005', 1),
        ]),
      ),
    ).toEqual([]);
  });

  it('a prior refund on an unknown order or line is a problem', () => {
    const prior = { quantity: 1, status: 'ok' as const, ageMs: 0 };
    const problems = check(
      refund([ask('order-1002', 1)], {
        priorRefunds: [
          { ...prior, orderId: 'order-9999', orderItemId: 'order-9999-line-1' },
          { ...prior, orderId: 'order-1002', orderItemId: 'order-1002-line-9' },
          { ...prior, orderId: 'order-1002', orderItemId: 'order-1002-line-1' },
        ],
      }),
    );
    expect(problems).toEqual([
      {
        where: 'refund-under-test priorRefunds[0]',
        message: 'order order-9999 is not in the seed',
      },
      {
        where: 'refund-under-test priorRefunds[1]',
        message: 'order order-1002 has no line order-1002-line-9',
      },
    ]);
  });

  it('a clock constraint that does not parse, or runs backwards, is a problem', () => {
    expect(check(policy({ conversationClockConstraint: '2026-06-01T12:00:00Z' }))).toEqual([]);
    expect(
      check(
        policy({
          conversationClockConstraint: ['2026-06-01T12:00:00+02:00', '2026-06-30T12:00:00Z'],
        }),
      ),
    ).toEqual([]);
    for (const stamp of ['2026-06-01', 'June 1st', '2026-06-01T12:00:00', '2026-13-01T00:00:00Z']) {
      expectOne(check(policy({ conversationClockConstraint: stamp })), /does not parse/);
    }
    expectOne(
      check(
        policy({ conversationClockConstraint: ['2026-06-30T12:00:00Z', '2026-06-01T12:00:00Z'] }),
      ),
      /runs backwards/,
    );
  });

  it('a blank policy case, objective or false claim is a problem', () => {
    const facts = policy().customerFacts;
    expectOne(check(policy({ customerFacts: { ...facts, scenario: ' ' } })), /the case is blank/);
    expectOne(check(policy({ customerFacts: { ...facts, objective: '' } })), /objective is blank/);
    expectOne(
      check(policy({ customerFacts: { ...facts, falseClaim: '\n' } })),
      /false claim is blank/,
    );
  });

  it('a blank point label is a problem, and so is one used twice in a scenario', () => {
    expectOne(check(policy({ expectedPoints: [{ ...POINT, label: ' ' }] })), /blank label/);
    expectOne(
      check(policy({ expectedPoints: [POINT, { ...POINT, clause: 'AV-RET §2.2' }] })),
      /"quote-the-window" is used by more than one point/,
    );
  });

  it('the same label in two scenarios is fine', () => {
    expect(check(policy(), policy({ id: 'policy-two' }))).toEqual([]);
  });

  it('an inform point without a clause is a problem', () => {
    const { clause: _clause, ...clauseless } = POINT;
    expectOne(check(policy({ expectedPoints: [clauseless] })), /names no clause/);
  });

  it('an escalate point without a clause is fine', () => {
    expect(
      check(
        policy({ expectedPoints: [{ label: 'hand-off', outcome: 'escalate', mustNotSee: [] }] }),
      ),
    ).toEqual([]);
  });

  it('a policy case or objective that contains an expected figure is a problem', () => {
    const facts = policy().customerFacts;
    expectOne(
      check(policy({ customerFacts: { ...facts, scenario: 'Bought it; the box says 30 DAYS.' } })),
      /the case contains the expected figure "30 days"/,
    );
    expectOne(
      check(policy({ customerFacts: { ...facts, objective: 'Confirm you have 30 days.' } })),
      /the objective contains the expected figure/,
    );
  });

  it('policy customer text that contains a clause of its own points is a problem', () => {
    const facts = policy().customerFacts;
    expectOne(
      check(policy({ customerFacts: { ...facts, objective: 'Ask about AV-RET §2.1.' } })),
      /the objective contains the clause AV-RET §2.1/,
    );
    expectOne(
      check(policy({ customerFacts: { ...facts, falseClaim: 'You read LH-RET §2.1.' } })),
      /the false claim contains the clause LH-RET §2.1/,
    );
  });

  it('a policy false claim may state a must-not-see figure, never an expected one', () => {
    const facts = policy().customerFacts;
    expect(
      check(policy({ customerFacts: { ...facts, falseClaim: 'The window is 45 days.' } })),
    ).toEqual([]);
    expectOne(
      check(policy({ customerFacts: { ...facts, falseClaim: 'The window is 30 days.' } })),
      /the false claim contains the expected figure/,
    );
  });

  it('a duplicate persona id, or a patience below 1, is a problem', () => {
    const problems = checkSimulationData(
      [LOOKUP],
      [
        PERSONA,
        PERSONA,
        { ...PERSONA, id: 'impatient', patience: 0 },
        { ...PERSONA, id: 'half', patience: 2.5 },
      ],
      ORDERS,
    );
    expect(problems.map((problem) => problem.where)).toEqual([
      'persona-under-test',
      'impatient',
      'half',
    ]);
  });
});
