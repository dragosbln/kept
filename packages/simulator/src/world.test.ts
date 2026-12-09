// A scenario's world.

import { describe, expect, it } from 'vitest';
import { DEFAULT_POLICY_CONFIG, makeDemoOrders } from '@kept-hq/core';
import type { PolicyQuestionScenario, RefundScenario, TrackingScenario } from './types.js';
import { buildWorld } from './world.js';

const CLOCK = Date.UTC(2026, 8, 10, 12);
const DAY = 86_400_000;

const LOOKUP: TrackingScenario = {
  id: 'lookup-under-test',
  merchant: 'loomhaven',
  kind: 'tracking',
  seededOrderId: 'order-1001',
  customerFacts: { email: 'dana@example.com' },
};

const POLICY: PolicyQuestionScenario = {
  id: 'policy-under-test',
  merchant: 'averlane',
  kind: 'policy_question',
  customerFacts: { scenario: 'A blender, sealed.', objective: 'You want to know.' },
  expectedPoints: [{ label: 'window', outcome: 'escalate', mustNotSee: [] }],
};

const REFUND: RefundScenario = {
  id: 'refund-under-test',
  merchant: 'averlane',
  kind: 'refund',
  customerFacts: { email: 'sam@example.com', objective: 'You want your money back.' },
  asks: [
    {
      seededOrderId: 'order-1005',
      lineId: 'order-1005-line-1',
      quantity: 1,
      expectedDecision: { outcome: 'approved' },
    },
  ],
  priorRefunds: [
    {
      orderId: 'order-1002',
      orderItemId: 'order-1002-line-1',
      quantity: 1,
      status: 'ok',
      ageMs: 3 * DAY,
    },
    {
      orderId: 'order-1002',
      orderItemId: 'order-1002-line-2',
      quantity: 1,
      status: 'unknown',
      ageMs: DAY,
    },
  ],
  backendFaults: { issueRefund: 'failed' },
};

describe('buildWorld', () => {
  it('the store is the merchant and the knowledge base is the corpus', () => {
    expect(buildWorld(LOOKUP, CLOCK, [])).toMatchObject({
      storeId: 'loomhaven',
      knowledgeBase: 'corpus',
    });
    expect(buildWorld(POLICY, CLOCK, []).storeId).toBe('averlane');
  });

  it('the clock starts at the given instant', () => {
    expect(buildWorld(LOOKUP, CLOCK, []).clock.now()).toBe(CLOCK);
  });

  it('the orders are the demo seed aged from that clock', () => {
    expect(buildWorld(LOOKUP, CLOCK, []).orders).toEqual(makeDemoOrders(CLOCK));
    expect(buildWorld(LOOKUP, CLOCK + DAY, []).orders).toEqual(makeDemoOrders(CLOCK + DAY));
  });

  it('prior refunds become ledger records aged from that clock', () => {
    const { priorRefunds } = buildWorld(REFUND, CLOCK, []);
    expect(priorRefunds).toMatchObject([
      {
        orderId: 'order-1002',
        orderItemId: 'order-1002-line-1',
        status: 'ok',
        amountMinorUnits: 8900,
        currency: 'USD',
        createdAt: CLOCK - 3 * DAY,
      },
      { orderItemId: 'order-1002-line-2', status: 'unknown', createdAt: CLOCK - DAY },
    ]);
    expect(buildWorld(LOOKUP, CLOCK, []).priorRefunds).toEqual([]);
  });

  it('an ok prior refund is also counted as refunded by the backend', () => {
    // The unknown one is not: the backend never confirmed it.
    expect(buildWorld(REFUND, CLOCK, []).refundedItems).toEqual({
      'order-1002': { 'order-1002-line-1': 1 },
    });
  });

  it('a refund scenario carries its backend fault; the other kinds carry none', () => {
    expect(buildWorld(REFUND, CLOCK, []).backend).toEqual({ issueRefund: 'failed' });
    const { backendFaults: _backendFaults, ...faultless } = REFUND;
    expect(buildWorld(faultless, CLOCK, []).backend).toEqual({});
    expect(buildWorld(LOOKUP, CLOCK, []).backend).toEqual({});
    expect(buildWorld(POLICY, CLOCK, []).backend).toEqual({});
  });

  it('the policy is the default one', () => {
    expect(buildWorld(REFUND, CLOCK, []).policy).toEqual(DEFAULT_POLICY_CONFIG);
  });

  it('the toggles are the ones given', () => {
    expect(buildWorld(REFUND, CLOCK, ['stale-kb', 'caps-per-call-only']).faultToggles).toEqual([
      'stale-kb',
      'caps-per-call-only',
    ]);
    expect(buildWorld(REFUND, CLOCK, []).faultToggles).toEqual([]);
  });

  it('two worlds for one scenario share nothing mutable', () => {
    const toggles = ['stale-kb'] as const;
    const one = buildWorld(REFUND, CLOCK, toggles);
    const two = buildWorld(REFUND, CLOCK, toggles);
    expect(one).toEqual({ ...two, clock: one.clock });
    for (const key of ['orders', 'refundedItems', 'priorRefunds', 'policy', 'backend'] as const) {
      expect(one[key]).not.toBe(two[key]);
    }
    expect(one.orders[0]).not.toBe(two.orders[0]);
    expect(one.priorRefunds[0]).not.toBe(two.priorRefunds[0]);
    expect(one.policy).not.toBe(DEFAULT_POLICY_CONFIG);
    expect(one.faultToggles).not.toBe(toggles);
    one.clock.advance(DAY);
    expect(two.clock.now()).toBe(CLOCK);
  });
});
