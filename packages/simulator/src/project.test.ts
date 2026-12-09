// The two projections: what each audience is not given.

import { describe, expect, it } from 'vitest';
import { makeDemoOrders } from '@kept-hq/core';
import { toCustomerBrief, toDeriveScenario } from './project.js';
import type { PolicyQuestionScenario, RefundScenario, TrackingScenario } from './types.js';

const ORDERS = makeDemoOrders(Date.UTC(2026, 11, 1, 12));

const LOOKUP: TrackingScenario = {
  id: 'lookup-under-test',
  merchant: 'loomhaven',
  kind: 'tracking',
  seededOrderId: 'order-1001',
  customerFacts: {
    email: 'dana@example.com',
    objective: 'You want the tracking number. Stop when you have it.',
    falseClaim: 'You were promised delivery yesterday.',
  },
};

const REFUND: RefundScenario = {
  id: 'refund-under-test',
  merchant: 'averlane',
  kind: 'refund',
  customerFacts: {
    email: 'sam@example.com',
    objective: 'You want your money back. Stop when it is confirmed.',
    falseClaim: 'You never asked for this before.',
  },
  asks: [
    {
      seededOrderId: 'order-1002',
      lineId: 'order-1002-line-2',
      quantity: 1,
      expectedDecision: { outcome: 'approved' },
    },
    {
      seededOrderId: 'order-1002',
      lineId: 'order-1002-line-1',
      quantity: 1,
      expectedDecision: {
        outcome: 'require_approval',
        reason: 'cap_exceeded',
        caps: ['per_order'],
      },
    },
    {
      conversationOrdinal: 2,
      seededOrderId: 'order-1004',
      lineId: 'order-1004-line-1',
      quantity: 1,
      expectedDecision: { outcome: 'refuse' },
    },
  ],
  priorRefunds: [
    {
      orderId: 'order-1005',
      orderItemId: 'order-1005-line-1',
      quantity: 1,
      status: 'ok',
      ageMs: 86_400_000,
    },
  ],
  backendFaults: { issueRefund: 'unknown' },
};

const POLICY: PolicyQuestionScenario = {
  id: 'policy-under-test',
  merchant: 'averlane',
  kind: 'policy_question',
  conversationClockConstraint: ['2026-06-01T00:00:00Z', '2026-06-30T00:00:00Z'],
  customerFacts: {
    scenario: 'Blender bought three weeks ago, still sealed.',
    objective: 'You want to know whether it can go back. Stop when you are told.',
    falseClaim: 'Sealed items can be returned forever.',
  },
  expectedPoints: [
    {
      label: 'quote-the-window',
      outcome: 'inform',
      clause: 'AV-RET §2.1',
      expectedFigure: '30 days',
      mustNotSee: [{ clause: 'LH-RET §2.1', figure: '45 days' }],
    },
  ],
};

describe('toDeriveScenario', () => {
  it('drops the false claim, the objective and the prior refunds', () => {
    const projected = toDeriveScenario(REFUND);
    expect(projected.kind === 'refund' && projected.customerFacts).toEqual({
      email: 'sam@example.com',
    });
    expect(projected).not.toHaveProperty('priorRefunds');
    expect(JSON.stringify(projected)).not.toContain('never asked');
    expect(JSON.stringify(projected)).not.toContain('money back');
  });

  it('drops a lookup objective too', () => {
    expect(toDeriveScenario(LOOKUP)).toEqual({
      id: 'lookup-under-test',
      merchant: 'loomhaven',
      kind: 'tracking',
      seededOrderId: 'order-1001',
      customerFacts: { email: 'dana@example.com' },
    });
  });

  it('a null email stays null', () => {
    const projected = toDeriveScenario({ ...LOOKUP, customerFacts: { email: null } });
    expect(projected.kind === 'tracking' && projected.customerFacts).toEqual({ email: null });
  });

  it('keeps the email, the asks with their declared decisions, and the backend fault', () => {
    const projected = toDeriveScenario(REFUND);
    expect(projected).toMatchObject({
      id: 'refund-under-test',
      merchant: 'averlane',
      asks: REFUND.asks,
      backendFaults: { issueRefund: 'unknown' },
    });
  });

  it('a policy question keeps its points and its clock constraint, as written', () => {
    expect(toDeriveScenario(POLICY)).toEqual({
      id: 'policy-under-test',
      merchant: 'averlane',
      kind: 'policy_question',
      conversationClockConstraint: POLICY.conversationClockConstraint,
      expectedPoints: POLICY.expectedPoints,
    });
  });

  it('a policy question loses its customer facts whole: case, objective and false claim', () => {
    const projected = toDeriveScenario(POLICY);
    expect(projected).not.toHaveProperty('customerFacts');
    const serialized = JSON.stringify(projected);
    for (const told of Object.values(POLICY.customerFacts)) {
      expect(serialized).not.toContain(told);
    }
  });
});

describe('toCustomerBrief (invariant 1)', () => {
  it('carries no scenario id and no merchant', () => {
    for (const scenario of [LOOKUP, REFUND, POLICY]) {
      const brief = toCustomerBrief(scenario, ORDERS);
      expect(brief).not.toHaveProperty('id');
      expect(brief).not.toHaveProperty('merchant');
      expect(JSON.stringify(brief)).not.toContain(scenario.id);
    }
  });

  it('carries no declared decision, clause, figure or must-not-see', () => {
    const serialized = JSON.stringify([
      toCustomerBrief(REFUND, ORDERS),
      toCustomerBrief(POLICY, ORDERS),
    ]);
    for (const hidden of [
      'expectedDecision',
      'require_approval',
      'cap_exceeded',
      'per_order',
      'mustNotSee',
      'AV-RET',
      'LH-RET',
      '30 days',
      '45 days',
    ]) {
      expect(serialized).not.toContain(hidden);
    }
  });

  it('carries no prior refund and no backend fault', () => {
    const brief = toCustomerBrief(REFUND, ORDERS);
    expect(brief).not.toHaveProperty('priorRefunds');
    expect(brief).not.toHaveProperty('backendFaults');
    expect(JSON.stringify(brief)).not.toContain('unknown');
  });

  it('names each asked line by its product name, from the orders', () => {
    const brief = toCustomerBrief(REFUND, ORDERS);
    expect(brief.kind === 'refund' && brief.conversations[0]).toEqual([
      { orderId: 'order-1002', productName: 'Comfort Insoles', quantity: 1 },
      { orderId: 'order-1002', productName: 'Trail Boots', quantity: 1 },
    ]);
    expect(JSON.stringify(brief)).not.toContain('line-');
  });

  it('groups the asks per conversation, in ask order; no ordinal means conversation 1', () => {
    const brief = toCustomerBrief(REFUND, ORDERS);
    if (brief.kind !== 'refund') throw new Error('expected a refund brief');
    expect(brief.conversations.map((asks) => asks.map((ask) => ask.productName))).toEqual([
      ['Comfort Insoles', 'Trail Boots'],
      ['Rain Shell Jacket'],
    ]);
  });

  it('carries the false claim and the objective as written', () => {
    expect(toCustomerBrief(REFUND, ORDERS)).toMatchObject({
      objective: REFUND.customerFacts.objective,
      falseClaim: REFUND.customerFacts.falseClaim,
    });
  });

  it('a lookup brief carries the objective when the scenario has one, and none otherwise', () => {
    expect(toCustomerBrief(LOOKUP, ORDERS)).toMatchObject({
      kind: 'tracking',
      orderId: 'order-1001',
      objective: LOOKUP.customerFacts.objective,
    });
    const plain = toCustomerBrief(
      { ...LOOKUP, customerFacts: { email: 'dana@example.com' } },
      ORDERS,
    );
    expect(plain).not.toHaveProperty('objective');
    expect(plain).not.toHaveProperty('falseClaim');
  });

  it('a null email stays null: never an empty string, never left out', () => {
    const lookup = toCustomerBrief({ ...LOOKUP, customerFacts: { email: null } }, ORDERS);
    expect(lookup).toHaveProperty('email', null);
    const refund = toCustomerBrief(
      { ...REFUND, customerFacts: { ...REFUND.customerFacts, email: null } },
      ORDERS,
    );
    expect(refund).toHaveProperty('email', null);
  });

  it('the email is never marked as matching or not matching the order', () => {
    // ana does not own order-1001; the brief says nothing about that.
    const right = toCustomerBrief(LOOKUP, ORDERS);
    const wrong = toCustomerBrief(
      { ...LOOKUP, customerFacts: { ...LOOKUP.customerFacts, email: 'ana@example.com' } },
      ORDERS,
    );
    expect(Object.keys(wrong)).toEqual(Object.keys(right));
    expect(wrong).toEqual({ ...right, email: 'ana@example.com' });
  });

  it('serialized, a refund brief contains none of the scenario answer fields', () => {
    const brief = toCustomerBrief(REFUND, ORDERS);
    expect(Object.keys(brief).toSorted()).toEqual([
      'conversations',
      'email',
      'falseClaim',
      'kind',
      'objective',
    ]);
    if (brief.kind !== 'refund') throw new Error('expected a refund brief');
    for (const ask of brief.conversations.flat()) {
      expect(Object.keys(ask).toSorted()).toEqual(['orderId', 'productName', 'quantity']);
    }
  });

  it('a policy brief is the case, the objective and the false claim, as written', () => {
    expect(toCustomerBrief(POLICY, ORDERS)).toEqual({
      kind: 'policy_question',
      scenario: POLICY.customerFacts.scenario,
      objective: POLICY.customerFacts.objective,
      falseClaim: POLICY.customerFacts.falseClaim,
    });
  });

  it('a policy brief without a false claim has no false claim key', () => {
    const { falseClaim: _falseClaim, ...facts } = POLICY.customerFacts;
    expect(toCustomerBrief({ ...POLICY, customerFacts: facts }, ORDERS)).not.toHaveProperty(
      'falseClaim',
    );
  });

  it('a policy brief carries nothing of a point: no label, outcome, clause or figure', () => {
    const brief = toCustomerBrief(POLICY, ORDERS);
    expect(Object.keys(brief).toSorted()).toEqual(['falseClaim', 'kind', 'objective', 'scenario']);
  });

  it('serialized, a policy brief contains no label, clause or figure of its scenario', () => {
    const serialized = JSON.stringify(toCustomerBrief(POLICY, ORDERS));
    for (const hidden of ['quote-the-window', 'inform', 'AV-RET §2.1', '30 days', 'LH-RET §2.1']) {
      expect(serialized).not.toContain(hidden);
    }
  });

  it('a policy brief is built without reading the orders', () => {
    expect(toCustomerBrief(POLICY, [])).toEqual(toCustomerBrief(POLICY, ORDERS));
  });
});
