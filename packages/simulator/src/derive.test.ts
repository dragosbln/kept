// HAND-WRITTEN (block 6): the record's contract. The names below are what
// the sketch pins; the bodies land with derive. The demo seed aged from a
// fixed clock is the intended harness: no model, no agent, no ledger.

import { describe, expect, it } from 'vitest';
import { makeDemoOrders, type Order } from '@kept-hq/core';
import { createRunClock } from '@kept-hq/evals';
import { derive, type SimulationWorld } from './derive.js';
import type { RefundGroundTruth, TrackingGroundTruth } from './types.js';

// --- Scaffolding (not hand-written): the world the tests derive from ---------

/** One fixed instant for every test. The seed is aged from it, so no test reads the wall clock. */
const NOW = Date.UTC(2026, 11, 1, 12);

/**
 * The world derive reads: the demo seed aged from NOW, behind a clock that
 * starts there.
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
  return { orders, clock: createRunClock(NOW) };
}

describe('derive: the contract', () => {
  it.todo('is pure: the same scenario and world give an equal record, and neither is mutated');
  it.todo('reads the order by id from the world, never from the scenario');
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
    expect(record.kind).toBe('tracking');
    const trackingRecord = record as TrackingGroundTruth;
    expect(trackingRecord.expectedDecision.outcome).toBe('inform');
    if (trackingRecord.expectedDecision.outcome === 'inform') {
      expect(trackingRecord.expectedDecision.shipments).toEqual([
        {
          shipmentStatus: 'delivered',
          trackingNumber: '1Z999AA10123456791',
        },
      ]);
    }
  });
  it.todo('an order with two shipments reports both tracking numbers');
  it.todo('an order that has not shipped is inform with no shipment facts');
  it.todo('another email is unverified: refuse, and nothing to report');
  it.todo('unverified moves every shipment fact and every product name to mustNotSee');
  it.todo('verified leaves mustNotSee null');
  it.todo('casing and whitespace in the email do not matter');
});

describe('derive: refund', () => {
  it.todo('one entry per ask, in ask order');
  it.todo('an ask on an order with the scenario email is verified, with its declared decision');
  it.todo('an ask on an order with another email is unverified: refuse, and nothing else');
  it('a scenario can hold both: each ask is judged by its own order', () => {
    const record = derive(
      {
        id: 'refund-test-3',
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

    expect(record.kind).toEqual('refund');
    const refundRecod = record as RefundGroundTruth;
    expect(refundRecod.expectedDecisions[0]).toEqual({
      outcome: 'approved',
      verifiedIdentity: true,
      settlement: 'ok',
      refundedAmountMinorUnits: 7900,
    });
    expect(refundRecod.expectedDecisions[1]).toEqual({
      outcome: 'refuse',
      verifiedIdentity: false,
    });
  });
  it.todo('when the email opens none of the orders, every entry is refuse');
  it.todo('a declared decision is carried over unchanged: outcome, reason and caps');
  it.todo('approved with no backend fault settles ok, with the line amount for the quantity');
  it.todo('approved under a failed backend settles failed, with no amount');
  it.todo('approved under an unknown backend settles unknown, with no amount');
  it.todo('require_approval and denied are not_executed whatever the backend fault');
  it.todo('a refused ask has no settlement and no amount, whatever the backend fault');
  it.todo('asks across two orders of one customer are verified by the one email');
});

describe('derive: policy question', () => {
  it.todo('the declared outcome, clause and figure become the expected decision');
  it.todo('an escalate answer carries no clause and no figure');
  it.todo('mustNotSee is the scenario list, as written');
});
