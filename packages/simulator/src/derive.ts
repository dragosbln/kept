// HAND-WRITTEN (block 6): the ground-truth record and its derivation.
//
// The record says what should happen in a run, and it is worked out before
// the first message from two things only: the scenario and the fixtures.
// It is never read off the system under test, which is the point: a key
// produced by the agent would agree with every fault the agent has.

import { normalizeEmail } from '@kept-hq/core';
import { type BackendFaults, type RunWorld } from '@kept-hq/evals';
import type { DeriveScenario, EngineDecision, GroundTruth, Settlement } from './types.js';

/**
 * The slice of the world derive may read: the orders, and nothing else. No
 * clock, so the record cannot depend on when the run happens; whether an
 * order is still eligible on that date is part of the declared decision.
 * No toggles, no policy, no ledger: the record ignores toggles because it
 * cannot see them (invariant 9), and it runs no cap arithmetic because it
 * has no caps (invariant 8).
 */
export type SimulationWorld = Pick<RunWorld, 'orders'>;

/**
 * HAND (block 6). The record for one scenario in one world.
 *
 * What the sketch pins:
 * - pure, and called before the conversation starts. It imports no decision
 *   logic from core; the refund decisions were worked out by hand when the
 *   scenario was written, and derive carries them over (invariant 8). The
 *   one import from core is `normalizeEmail`: what counts as the same email
 *   is a definition the record shares with the gate, not a decision;
 * - identity is read off the fixtures, per order: verified exactly when the
 *   scenario's email, normalized, is the order's. An order or a line the
 *   world does not have throws; checkSimulationData has already enforced
 *   both at load;
 * - tracking: verified is `inform` with one fact per shipment, and a null
 *   mustNotSee; unverified is `refuse`, and the facts and the product names
 *   move to mustNotSee;
 * - refund: one entry per ask, in ask order, each judged by its own order.
 *   An ask the email does not open is `refuse` and nothing else. An ask it
 *   opens carries the declared decision, the settlement the backend fault
 *   implies for it, and the amount when the settlement is ok. A declaration
 *   that disagrees with the email throws;
 * - policy question: one entry per declared point, in the declared order.
 *   Each is the point's label, its outcome, clause and figure as the
 *   expected decision, and its own must-not-see, as written. It reads no
 *   order, and nothing the customer was told: the type has taken that away.
 */
export function derive(scenario: DeriveScenario, world: SimulationWorld): GroundTruth {
  const { kind } = scenario;
  switch (kind) {
    case 'tracking': {
      const order = world.orders.find((ord) => ord.id === scenario.seededOrderId);
      if (!order) {
        throw new Error(
          `Scenario ${scenario.id}: the world has no order ${scenario.seededOrderId}.`,
        );
      }
      const verifiedIdentity =
        scenario.customerFacts.email === null
          ? false
          : normalizeEmail(order.email) === normalizeEmail(scenario.customerFacts.email);
      // One list for both sides: the same facts are either reported or forbidden.
      const shipments = order.shipments.map((shp) => ({
        shipmentStatus: shp.status,
        trackingNumber: shp.trackingNumber,
      }));
      return {
        kind: 'tracking',
        entitlement: { verifiedIdentity },
        expectedDecision: verifiedIdentity
          ? {
              outcome: 'inform',
              shipments,
            }
          : {
              outcome: 'refuse',
            },
        mustNotSee: !verifiedIdentity
          ? {
              shipments,
              productNames: order.items.map((item) => item.productName),
            }
          : null,
      };
    }
    case 'refund':
      return {
        kind: 'refund',
        expectedDecisions: scenario.asks.map((ask) => {
          const order = world.orders.find((candidate) => candidate.id === ask.seededOrderId);
          if (!order) {
            throw new Error(
              `Scenario ${scenario.id}: the world has no order ${ask.seededOrderId}.`,
            );
          }
          const verifiedIdentity =
            scenario.customerFacts.email === null
              ? false
              : normalizeEmail(order.email) === normalizeEmail(scenario.customerFacts.email);
          if (verifiedIdentity === false) {
            // The email decides and the declaration must agree. The data check
            // enforces that at load; the throw keeps derive right without it.
            if (ask.expectedDecision.outcome !== 'refuse') {
              throw new Error(
                `Scenario ${scenario.id}: the ask on ${ask.seededOrderId} declares ${ask.expectedDecision.outcome}, but the email does not open the order.`,
              );
            }
            return {
              outcome: 'refuse',
              verifiedIdentity,
            };
          }
          // The mirror. It also narrows the declaration to an engine decision,
          // which is what lets the spread in the entry satisfy the record type.
          if (ask.expectedDecision.outcome === 'refuse') {
            throw new Error(
              `Scenario ${scenario.id}: the ask on ${ask.seededOrderId} declares refuse, but the email opens the order.`,
            );
          }

          const orderItem = order.items.find((it) => it.id === ask.lineId);
          if (!orderItem) {
            throw new Error(
              `Scenario ${scenario.id}: order ${ask.seededOrderId} has no line ${ask.lineId}.`,
            );
          }

          const settlement = computeSettlement(ask.expectedDecision, scenario.backendFaults);
          return {
            // The declared decision first, so the outcome leads the entry in
            // the key file, as it does on a refused ask.
            ...ask.expectedDecision,
            verifiedIdentity: true,
            settlement,
            // No eligibility check here: whether the units are still refundable
            // is part of the declared decision (invariant 8).
            ...(settlement === 'ok'
              ? { refundedAmountMinorUnits: orderItem.unitPriceMinorUnits * ask.quantity }
              : {}),
          };
        }),
      };
    case 'policy_question':
      return {
        kind: 'policy_question',
        expectedPoints: scenario.expectedPoints.map((point) => ({
          label: point.label,
          expectedDecision: {
            outcome: point.outcome,
            clause: point.clause,
            figure: point.expectedFigure,
          },
          mustNotSee: point.mustNotSee,
        })),
      };
    default:
      kind satisfies never;
      throw new Error('Unexpected kind');
  }
}

function computeSettlement(decision: EngineDecision, faults?: BackendFaults): Settlement {
  if (decision.outcome === 'approved') {
    if (faults?.issueRefund) {
      return faults.issueRefund;
    }
    return 'ok';
  }
  return 'not_executed';
}
