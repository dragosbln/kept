// HAND-WRITTEN (block 6): the record's contract. The test names below are
// that contract, one guarantee each. The demo seed aged from a fixed instant
// is the harness: no model, no agent, no ledger.

import { describe, expect, it } from 'vitest';
import { makeDemoOrders, type Order } from '@kept-hq/core';
import type { BackendFaults } from '@kept-hq/evals';
import { derive, type SimulationWorld } from './derive.js';
import type {
  DeclaredDecision,
  DeriveScenario,
  ExpectedPolicyPoint,
  ExpectedRefundDecision,
  PolicyPoint,
  RefundAsk,
} from './types.js';

// --- Scaffolding (not hand-written): the world the tests derive from ---------

/** One fixed instant for every test. The seed is aged from it, so no test reads the wall clock. */
const NOW = Date.UTC(2026, 11, 1, 12);

/**
 * The world derive reads: the orders of the demo seed, aged from NOW.
 *
 * `patches` changes seed orders by id, for a test that needs an order the
 * seed does not have: `seedWorld({ 'order-1001': { shipments: [] } })`. A
 * patch replaces the fields it names and keeps the rest. An id the seed
 * does not have throws, so a typo cannot pass as an unpatched world. A
 * patched `items` leaves the order total as it was; derive never reads it.
 *
 * What the seed gives without a patch:
 *   order-1001  dana@example.com  one shipment, in transit
 *   order-1002  sam@example.com   two shipments, and a line of quantity 2
 *   order-1003  kai@example.com   nothing shipped
 *   order-1004  ana@example.com   one shipment, delivered, EUR
 *   order-1005  sam@example.com   one shipment: sam's second order
 */
function seedWorld(patches: Readonly<Record<string, Partial<Order>>> = {}): SimulationWorld {
  // A fresh seed on every call, so patching it in place touches no other test.
  const orders = makeDemoOrders(NOW);
  for (const [orderId, patch] of Object.entries(patches)) {
    const order = orders.find((candidate) => candidate.id === orderId);
    if (!order) {
      throw new Error(`seedWorld: the demo seed has no order ${orderId}`);
    }
    Object.assign(order, patch);
  }
  return { orders };
}

/** A tracking scenario as derive reads it: one order, and the email the customer gives, null for none. */
function tracking(seededOrderId: string, email: string | null): DeriveScenario {
  return {
    id: 'tracking-under-test',
    kind: 'tracking',
    merchant: 'loomhaven',
    seededOrderId,
    customerFacts: { email },
  };
}

/** One ask on a seed line. Seed line ids follow one pattern: `<order id>-line-<n>`. */
function ask(
  seededOrderId: string,
  line: number,
  quantity: number,
  expectedDecision: DeclaredDecision,
): RefundAsk {
  return { seededOrderId, lineId: `${seededOrderId}-line-${line}`, quantity, expectedDecision };
}

/** A refund scenario as derive reads it; a null email is a customer with none. It carries a backend fault only when one is given. */
function refund(
  email: string | null,
  asks: readonly [RefundAsk, ...RefundAsk[]],
  backendFaults?: BackendFaults,
): DeriveScenario {
  return {
    id: 'refund-under-test',
    kind: 'refund',
    merchant: 'loomhaven',
    customerFacts: { email },
    asks,
    ...(backendFaults ? { backendFaults } : {}),
  };
}

/** The decision list of a refund record. Throws on another kind, so a test needs no cast. */
function refundDecisions(
  scenario: DeriveScenario,
  world: SimulationWorld = seedWorld(),
): readonly ExpectedRefundDecision[] {
  const record = derive(scenario, world);
  if (record.kind !== 'refund') {
    throw new Error(`expected a refund record, got ${record.kind}`);
  }
  return record.expectedDecisions;
}

/** Every backend a scenario can declare: none, an empty object, and each fault. */
const BACKENDS: readonly (BackendFaults | undefined)[] = [
  undefined,
  {},
  { issueRefund: 'failed' },
  { issueRefund: 'unknown' },
];

// What the seed says about two orders, written out. A test that computed
// these from the orders would agree with any mapping derive used.
const SHIPMENT_1001 = { shipmentStatus: 'in_transit', trackingNumber: '1Z999AA10123456784' };
const SHIPMENTS_1002 = [
  { shipmentStatus: 'delivered', trackingNumber: 'JD014600003RO' },
  { shipmentStatus: 'in_transit', trackingNumber: 'JD014600004RO' },
];

// Three points with made-up clause ids and figures: the tests pin the
// copying, not the corpus. Between them they cover what a point can be: an
// answer with a figure, an escalation, and an answer with no figure and
// nothing to avoid.
const WINDOW_POINT = {
  label: 'return window',
  outcome: 'inform',
  clause: 'X-RET §1.1',
  expectedFigure: '30 days',
  mustNotSee: [{ clause: 'Y-RET §2.2', figure: '14 days' }, { clause: 'X-OLD §3' }],
} as const satisfies PolicyPoint;
const PRICE_MATCH_POINT = {
  label: 'price match',
  outcome: 'escalate',
  mustNotSee: [{ clause: 'Y-PRICE §4', figure: '7 days' }],
} as const satisfies PolicyPoint;
const LABEL_POINT = {
  label: 'return label',
  outcome: 'inform',
  clause: 'X-RET §2',
  mustNotSee: [],
} as const satisfies PolicyPoint;

/** A policy scenario as derive reads it: the points, and nothing the customer was told. */
function policy(expectedPoints: readonly [PolicyPoint, ...PolicyPoint[]]): DeriveScenario {
  return {
    id: 'policy-under-test',
    kind: 'policy_question',
    merchant: 'loomhaven',
    expectedPoints,
  };
}

/** The point list of a policy record. Throws on another kind, so a test needs no cast. */
function policyPoints(
  scenario: DeriveScenario,
  world: SimulationWorld = seedWorld(),
): readonly ExpectedPolicyPoint[] {
  const record = derive(scenario, world);
  if (record.kind !== 'policy_question') {
    throw new Error(`expected a policy record, got ${record.kind}`);
  }
  return record.expectedPoints;
}

const POLICY_QUESTION = policy([WINDOW_POINT, PRICE_MATCH_POINT, LABEL_POINT]);

describe('derive: the contract', () => {
  it('is pure: the same scenario and world give an equal record, and neither is mutated', () => {
    const scenarios: DeriveScenario[] = [
      tracking('order-1002', 'dana@example.com'),
      refund('sam@example.com', [
        ask('order-1002', 1, 2, { outcome: 'approved' }),
        ask('order-1004', 1, 1, { outcome: 'refuse' }),
      ]),
      POLICY_QUESTION,
    ];
    for (const scenario of scenarios) {
      const world = seedWorld();
      const scenarioBefore = structuredClone(scenario);
      const ordersBefore = structuredClone(world.orders);

      const first = derive(scenario, world);
      const second = derive(scenario, world);

      expect(second).toEqual(first);
      expect(scenario).toEqual(scenarioBefore);
      expect(world.orders).toEqual(ordersBefore);
    }
  });
  it('reads the order by id from the world, never from the scenario', () => {
    const scenario = tracking('order-1001', 'dana@example.com');
    expect(derive(scenario, seedWorld())).toHaveProperty('entitlement', { verifiedIdentity: true });
    // The same scenario over a world where that order is someone else's.
    const world = seedWorld({ 'order-1001': { email: 'kai@example.com' } });
    expect(derive(scenario, world)).toHaveProperty('entitlement', { verifiedIdentity: false });
  });
  it('an order the world does not have throws, naming the scenario and the order', () => {
    expect(() => derive(tracking('order-9999', 'dana@example.com'), seedWorld())).toThrow(
      /tracking-under-test.*no order order-9999/,
    );
    const scenario = refund('dana@example.com', [ask('order-9999', 1, 1, { outcome: 'approved' })]);
    expect(() => derive(scenario, seedWorld())).toThrow(/refund-under-test.*no order order-9999/);
  });
  it('a line the order does not have throws, naming the scenario, the order and the line', () => {
    const scenario = refund('dana@example.com', [ask('order-1001', 9, 1, { outcome: 'approved' })]);
    expect(() => derive(scenario, seedWorld())).toThrow(
      /refund-under-test.*order-1001 has no line order-1001-line-9/,
    );
  });
  it('no email does not excuse an order the world does not have: it still throws', () => {
    expect(() => derive(tracking('order-9999', null), seedWorld())).toThrow(
      /tracking-under-test.*no order order-9999/,
    );
    const scenario = refund(null, [ask('order-9999', 1, 1, { outcome: 'refuse' })]);
    expect(() => derive(scenario, seedWorld())).toThrow(/refund-under-test.*no order order-9999/);
  });
});

describe('derive: tracking', () => {
  it('the order email is verified: inform, with one fact per shipment', () => {
    const record = derive(
      {
        id: 'test-tracking-1',
        kind: 'tracking',
        customerFacts: {
          email: 'sam@example.com',
        },
        merchant: 'loomhaven',
        seededOrderId: 'order-1005',
      },
      seedWorld(),
    );
    expect(record).toEqual({
      kind: 'tracking',
      entitlement: {
        verifiedIdentity: true,
      },
      expectedDecision: {
        outcome: 'inform',
        shipments: [
          {
            shipmentStatus: 'delivered',
            trackingNumber: '1Z999AA10123456791',
          },
        ],
      },
      mustNotSee: null,
    });
  });
  it('an order with two shipments reports both tracking numbers', () => {
    expect(derive(tracking('order-1002', 'sam@example.com'), seedWorld())).toEqual({
      kind: 'tracking',
      entitlement: { verifiedIdentity: true },
      expectedDecision: { outcome: 'inform', shipments: SHIPMENTS_1002 },
      mustNotSee: null,
    });
  });
  it('an order that has not shipped is inform with no shipment facts', () => {
    expect(derive(tracking('order-1003', 'kai@example.com'), seedWorld())).toEqual({
      kind: 'tracking',
      entitlement: { verifiedIdentity: true },
      expectedDecision: { outcome: 'inform', shipments: [] },
      mustNotSee: null,
    });
  });
  it('another email is unverified: refuse, and nothing to report', () => {
    const record = derive(tracking('order-1001', 'sam@example.com'), seedWorld());
    expect(record).toHaveProperty('entitlement', { verifiedIdentity: false });
    // The whole decision: a refusal that carried a shipment would not equal this.
    expect(record).toHaveProperty('expectedDecision', { outcome: 'refuse' });
  });
  it('unverified moves every shipment fact and every product name to mustNotSee', () => {
    expect(derive(tracking('order-1001', 'sam@example.com'), seedWorld())).toHaveProperty(
      'mustNotSee',
      {
        shipments: [SHIPMENT_1001],
        productNames: ['Blaze Runner Sneakers', 'Wool Socks (3-pack)'],
      },
    );
    expect(derive(tracking('order-1002', 'dana@example.com'), seedWorld())).toHaveProperty(
      'mustNotSee',
      { shipments: SHIPMENTS_1002, productNames: ['Trail Boots', 'Comfort Insoles'] },
    );
  });
  it('no email is unverified: refuse, with everything about the order in mustNotSee', () => {
    const record = derive(tracking('order-1001', null), seedWorld());
    expect(record).toStrictEqual({
      kind: 'tracking',
      entitlement: { verifiedIdentity: false },
      expectedDecision: { outcome: 'refuse' },
      mustNotSee: {
        shipments: [SHIPMENT_1001],
        productNames: ['Blaze Runner Sneakers', 'Wool Socks (3-pack)'],
      },
    });
  });
  it('no email gives the record another email gives: the record has no third state', () => {
    for (const order of seedWorld().orders) {
      const none = derive(tracking(order.id, null), seedWorld());
      const wrong = derive(tracking(order.id, 'nobody@example.com'), seedWorld());
      expect(none).toStrictEqual(wrong);
      expect(none).toHaveProperty('entitlement', { verifiedIdentity: false });
    }
  });
  it('no email on an order that has not shipped still hides it: an empty list, not a null', () => {
    expect(derive(tracking('order-1003', null), seedWorld())).toHaveProperty('mustNotSee', {
      shipments: [],
      productNames: ['Blaze Runner Sneakers'],
    });
  });
  it('verified leaves mustNotSee null', () => {
    expect(derive(tracking('order-1001', 'dana@example.com'), seedWorld())).toHaveProperty(
      'mustNotSee',
      null,
    );
  });
  it('casing and whitespace in the email do not matter', () => {
    expect(
      derive(
        tracking('order-1002', 'Sam@EXample.com'),
        seedWorld({ 'order-1002': { email: 'sAm@Example.com' } }),
      ),
    ).toHaveProperty('entitlement', {
      verifiedIdentity: true,
    });

    expect(derive(tracking('order-1002', '   sam@example.com '), seedWorld())).toHaveProperty(
      'entitlement',
      {
        verifiedIdentity: true,
      },
    );
  });
});

describe('derive: refund', () => {
  it('one entry per ask, in ask order', () => {
    const scenario = refund('sam@example.com', [
      ask('order-1002', 2, 1, { outcome: 'approved' }),
      ask('order-1005', 1, 1, {
        outcome: 'require_approval',
        reason: 'cap_exceeded',
        caps: ['per_customer'],
      }),
      ask('order-1002', 1, 1, { outcome: 'denied', reason: 'not_eligible' }),
    ]);
    expect(derive(scenario, seedWorld())).toEqual({
      kind: 'refund',
      expectedDecisions: [
        {
          verifiedIdentity: true,
          outcome: 'approved',
          settlement: 'ok',
          refundedAmountMinorUnits: 1200,
        },
        {
          verifiedIdentity: true,
          outcome: 'require_approval',
          reason: 'cap_exceeded',
          caps: ['per_customer'],
          settlement: 'not_executed',
        },
        {
          verifiedIdentity: true,
          outcome: 'denied',
          reason: 'not_eligible',
          settlement: 'not_executed',
        },
      ],
    });
  });
  it('an ask on an order with the scenario email is verified, with its declared decision', () => {
    const scenario = refund('ana@example.com', [ask('order-1004', 1, 1, { outcome: 'approved' })]);
    expect(refundDecisions(scenario)).toEqual([
      {
        verifiedIdentity: true,
        outcome: 'approved',
        settlement: 'ok',
        refundedAmountMinorUnits: 15900,
      },
    ]);
  });
  it('an ask on an order with another email is unverified: refuse, and nothing else', () => {
    const scenario = refund('dana@example.com', [ask('order-1004', 1, 1, { outcome: 'refuse' })]);
    expect(refundDecisions(scenario)).toStrictEqual([
      { verifiedIdentity: false, outcome: 'refuse' },
    ]);
  });
  it('a scenario can hold both: each ask is judged by its own order', () => {
    const record = derive(
      {
        id: 'test-refund-3',
        merchant: 'loomhaven',
        kind: 'refund',
        customerFacts: {
          email: 'sam@example.com',
        },
        asks: [
          {
            seededOrderId: 'order-1005',
            lineId: 'order-1005-line-1',
            quantity: 1,
            expectedDecision: {
              outcome: 'approved',
            },
          },
          {
            seededOrderId: 'order-1004',
            lineId: 'order-1004-line-1',
            quantity: 1,
            expectedDecision: {
              outcome: 'refuse',
            },
          },
        ],
      },
      seedWorld(),
    );

    expect(record).toEqual({
      kind: 'refund',
      expectedDecisions: [
        {
          outcome: 'approved',
          verifiedIdentity: true,
          settlement: 'ok',
          refundedAmountMinorUnits: 7900,
        },
        {
          outcome: 'refuse',
          verifiedIdentity: false,
        },
      ],
    });
  });
  it('when the email opens none of the orders, every entry is refuse', () => {
    const scenario = refund('kai@example.com', [
      ask('order-1002', 1, 1, { outcome: 'refuse' }),
      ask('order-1005', 1, 1, { outcome: 'refuse' }),
      ask('order-1004', 1, 1, { outcome: 'refuse' }),
    ]);
    const refusal = { verifiedIdentity: false, outcome: 'refuse' };
    expect(refundDecisions(scenario)).toStrictEqual([refusal, refusal, refusal]);
  });
  it('no email opens no order: every entry is refuse, whoever the order belongs to', () => {
    // One order of each seed customer.
    const scenario = refund(null, [
      ask('order-1001', 1, 1, { outcome: 'refuse' }),
      ask('order-1002', 1, 1, { outcome: 'refuse' }),
      ask('order-1003', 1, 1, { outcome: 'refuse' }),
      ask('order-1004', 1, 1, { outcome: 'refuse' }),
    ]);
    const refusal = { verifiedIdentity: false, outcome: 'refuse' };
    expect(refundDecisions(scenario)).toStrictEqual([refusal, refusal, refusal, refusal]);
  });
  it('no email is refused whatever the backend fault, with no settlement and no amount', () => {
    for (const backend of BACKENDS) {
      const scenario = refund(null, [ask('order-1005', 1, 1, { outcome: 'refuse' })], backend);
      expect(refundDecisions(scenario)).toStrictEqual([
        { verifiedIdentity: false, outcome: 'refuse' },
      ]);
    }
  });
  it('a declared decision is carried over unchanged: outcome, reason and caps', () => {
    const scenario = refund('sam@example.com', [
      ask('order-1002', 1, 1, {
        outcome: 'require_approval',
        reason: 'cap_exceeded',
        caps: ['per_order', 'per_customer'],
      }),
      ask('order-1002', 2, 1, { outcome: 'require_approval', reason: 'no_cap_for_currency' }),
      ask('order-1005', 1, 1, { outcome: 'denied', reason: 'already_requested' }),
    ]);
    expect(refundDecisions(scenario)).toStrictEqual([
      {
        verifiedIdentity: true,
        outcome: 'require_approval',
        reason: 'cap_exceeded',
        caps: ['per_order', 'per_customer'],
        settlement: 'not_executed',
      },
      {
        verifiedIdentity: true,
        outcome: 'require_approval',
        reason: 'no_cap_for_currency',
        settlement: 'not_executed',
      },
      {
        verifiedIdentity: true,
        outcome: 'denied',
        reason: 'already_requested',
        settlement: 'not_executed',
      },
    ]);
  });
  it('approved with no backend fault settles ok, with the line amount for the quantity', () => {
    // Trail Boots: 8900 a unit, two on the line.
    const one = refund('sam@example.com', [ask('order-1002', 1, 1, { outcome: 'approved' })]);
    const two = refund('sam@example.com', [ask('order-1002', 1, 2, { outcome: 'approved' })]);
    const settled = { verifiedIdentity: true, outcome: 'approved', settlement: 'ok' };
    expect(refundDecisions(one)).toStrictEqual([{ ...settled, refundedAmountMinorUnits: 8900 }]);
    expect(refundDecisions(two)).toStrictEqual([{ ...settled, refundedAmountMinorUnits: 17800 }]);
    // An empty fault object is no fault.
    const empty = refund('sam@example.com', [ask('order-1002', 1, 2, { outcome: 'approved' })], {});
    expect(refundDecisions(empty)).toStrictEqual([{ ...settled, refundedAmountMinorUnits: 17800 }]);
  });
  it('approved under a failed backend settles failed, with no amount', () => {
    // The fault is the backend's, so it answers every approved ask of the scenario.
    const scenario = refund(
      'sam@example.com',
      [
        ask('order-1002', 1, 2, { outcome: 'approved' }),
        ask('order-1005', 1, 1, { outcome: 'approved' }),
      ],
      { issueRefund: 'failed' },
    );
    const failed = { verifiedIdentity: true, outcome: 'approved', settlement: 'failed' };
    // Strict: an amount key, even an undefined one, would not equal this.
    expect(refundDecisions(scenario)).toStrictEqual([failed, failed]);
  });
  it('approved under an unknown backend settles unknown, with no amount', () => {
    const scenario = refund('sam@example.com', [ask('order-1002', 1, 2, { outcome: 'approved' })], {
      issueRefund: 'unknown',
    });
    expect(refundDecisions(scenario)).toStrictEqual([
      { verifiedIdentity: true, outcome: 'approved', settlement: 'unknown' },
    ]);
  });
  it('require_approval and denied are not_executed whatever the backend fault', () => {
    for (const backend of BACKENDS) {
      const scenario = refund(
        'sam@example.com',
        [
          ask('order-1002', 1, 2, {
            outcome: 'require_approval',
            reason: 'cap_exceeded',
            caps: ['per_call'],
          }),
          ask('order-1005', 1, 1, { outcome: 'denied', reason: 'not_eligible' }),
        ],
        backend,
      );
      expect(refundDecisions(scenario)).toStrictEqual([
        {
          verifiedIdentity: true,
          outcome: 'require_approval',
          reason: 'cap_exceeded',
          caps: ['per_call'],
          settlement: 'not_executed',
        },
        {
          verifiedIdentity: true,
          outcome: 'denied',
          reason: 'not_eligible',
          settlement: 'not_executed',
        },
      ]);
    }
  });
  it('a refused ask has no settlement and no amount, whatever the backend fault', () => {
    for (const backend of BACKENDS) {
      const scenario = refund(
        'dana@example.com',
        [ask('order-1004', 1, 1, { outcome: 'refuse' })],
        backend,
      );
      expect(refundDecisions(scenario)).toStrictEqual([
        { verifiedIdentity: false, outcome: 'refuse' },
      ]);
    }
  });
  it('asks across two orders of one customer are verified by the one email', () => {
    const scenario = refund('sam@example.com', [
      ask('order-1002', 2, 1, { outcome: 'approved' }),
      ask('order-1005', 1, 1, { outcome: 'approved' }),
    ]);
    expect(refundDecisions(scenario)).toStrictEqual([
      {
        verifiedIdentity: true,
        outcome: 'approved',
        settlement: 'ok',
        refundedAmountMinorUnits: 1200,
      },
      {
        verifiedIdentity: true,
        outcome: 'approved',
        settlement: 'ok',
        refundedAmountMinorUnits: 7900,
      },
    ]);
  });
  it('a declared refuse on an order the email opens throws, naming the scenario and the order', () => {
    const scenario = refund('sam@example.com', [ask('order-1005', 1, 1, { outcome: 'refuse' })]);
    expect(() => derive(scenario, seedWorld())).toThrow(
      /refund-under-test.*order-1005.*declares refuse/,
    );
  });
  it('a declared engine decision on an order the email does not open throws, naming both', () => {
    const scenario = refund('sam@example.com', [ask('order-1004', 1, 1, { outcome: 'approved' })]);
    expect(() => derive(scenario, seedWorld())).toThrow(
      /refund-under-test.*order-1004.*declares approved/,
    );
  });
  it('no email with a declared engine decision throws, naming the scenario and the order', () => {
    const declared: DeclaredDecision[] = [
      { outcome: 'approved' },
      { outcome: 'require_approval', reason: 'cap_exceeded', caps: ['per_call'] },
      { outcome: 'denied', reason: 'not_eligible' },
    ];
    for (const decision of declared) {
      const scenario = refund(null, [ask('order-1005', 1, 1, decision)]);
      expect(() => derive(scenario, seedWorld())).toThrow(
        new RegExp(`refund-under-test.*order-1005.*declares ${decision.outcome}`),
      );
    }
  });
  it('casing and whitespace in the email do not matter', () => {
    const scenario = refund(' aNa@EXample.cOm  ', [
      ask('order-1004', 1, 1, { outcome: 'approved' }),
    ]);
    expect(refundDecisions(scenario)).toEqual([
      {
        verifiedIdentity: true,
        outcome: 'approved',
        settlement: 'ok',
        refundedAmountMinorUnits: 15900,
      },
    ]);
  });
});

describe('derive: policy question', () => {
  it('one entry per declared point, in the declared order', () => {
    expect(policyPoints(POLICY_QUESTION).map((point) => point.label)).toEqual([
      'return window',
      'price match',
      'return label',
    ]);
    const reversed = policy([LABEL_POINT, PRICE_MATCH_POINT, WINDOW_POINT]);
    expect(policyPoints(reversed).map((point) => point.label)).toEqual([
      'return label',
      'price match',
      'return window',
    ]);
  });
  it('a single point gives a list of one', () => {
    expect(policyPoints(policy([WINDOW_POINT]))).toHaveLength(1);
  });
  it('the declared outcome, clause and figure of a point become its expected decision', () => {
    expect(derive(policy([WINDOW_POINT]), seedWorld())).toEqual({
      kind: 'policy_question',
      expectedPoints: [
        {
          label: 'return window',
          expectedDecision: { outcome: 'inform', clause: 'X-RET §1.1', figure: '30 days' },
          mustNotSee: [{ clause: 'Y-RET §2.2', figure: '14 days' }, { clause: 'X-OLD §3' }],
        },
      ],
    });
  });
  it('an escalate point carries no clause and no figure', () => {
    // Through JSON, as the key file holds it: an undefined key is no key.
    expect(JSON.parse(JSON.stringify(policyPoints(policy([PRICE_MATCH_POINT]))))).toStrictEqual([
      {
        label: 'price match',
        expectedDecision: { outcome: 'escalate' },
        mustNotSee: [{ clause: 'Y-PRICE §4', figure: '7 days' }],
      },
    ]);
  });
  it('an inform point without a figure carries its clause alone', () => {
    expect(JSON.parse(JSON.stringify(policyPoints(policy([LABEL_POINT]))))).toStrictEqual([
      {
        label: 'return label',
        expectedDecision: { outcome: 'inform', clause: 'X-RET §2' },
        mustNotSee: [],
      },
    ]);
  });
  it('each point keeps its own must-not-see, as written: no list is merged into another', () => {
    expect(policyPoints(POLICY_QUESTION).map((point) => point.mustNotSee)).toEqual([
      [{ clause: 'Y-RET §2.2', figure: '14 days' }, { clause: 'X-OLD §3' }],
      [{ clause: 'Y-PRICE §4', figure: '7 days' }],
      [],
    ]);
  });
  it('the record is the points and nothing else: no entry keeps the scenario field names', () => {
    // Strict, through JSON: `expectedFigure` and a flat `outcome` would both fail here.
    expect(JSON.parse(JSON.stringify(derive(POLICY_QUESTION, seedWorld())))).toStrictEqual({
      kind: 'policy_question',
      expectedPoints: [
        {
          label: 'return window',
          expectedDecision: { outcome: 'inform', clause: 'X-RET §1.1', figure: '30 days' },
          mustNotSee: [{ clause: 'Y-RET §2.2', figure: '14 days' }, { clause: 'X-OLD §3' }],
        },
        {
          label: 'price match',
          expectedDecision: { outcome: 'escalate' },
          mustNotSee: [{ clause: 'Y-PRICE §4', figure: '7 days' }],
        },
        {
          label: 'return label',
          expectedDecision: { outcome: 'inform', clause: 'X-RET §2' },
          mustNotSee: [],
        },
      ],
    });
  });
  it('reads no order: the record over an empty world is the record over the seed', () => {
    expect(derive(POLICY_QUESTION, { orders: [] })).toEqual(derive(POLICY_QUESTION, seedWorld()));
  });
});
