// The declared refund decisions against the engine with no fault on. The
// key stays hand-written (invariant 8): this test only reports. A
// disagreement means the declared answer or the engine is wrong, and
// reading the rules decides which; the test never rewrites a scenario.
//
// The replay is the tool layer's own path: the real registry over the demo
// backend, the in-memory ledger and the policy engine, in the world the
// simulator builds for the scenario. No model takes part. The scenario's
// email goes through verify_identity for each asked order, then each ask
// is executed in order, each chat with an identity that has proved nothing.

/* oxlint-disable no-await-in-loop -- asks are replayed one after another by design */

import { describe, expect, it } from 'vitest';
import {
  DEFAULT_POLICY_CONFIG,
  DemoBackend,
  InMemoryRefundLedger,
  PolicyEngine,
  Trace,
  createConversationIdentity,
  createToolRegistry,
  stubRetrievalService,
  type CapKind,
  type FaultToggle,
  type IssueRefundParams,
  type IssueRefundResponse,
  type Order,
  type OrderBackend,
  type RefundLedgerRecord,
  type ToolExecuteContext,
  type ToolResult,
} from '@kept-hq/core';
import type { BackendFaults, PriorRefund } from '@kept-hq/evals';
import { derive } from './derive.js';
import { toDeriveScenario } from './project.js';
import { REFUND_SCENARIOS } from './scenarios/index.js';
import type { DeclaredDecision, RefundAsk, RefundScenario, Settlement } from './types.js';
import { buildWorld } from './world.js';

// --- The replay ----------------------------------------------------------------------

/** Any instant serves: orders and prior refunds are aged from it, so no decision depends on which. */
const CLOCK = Date.UTC(2026, 8, 10, 12);
const DAY = 86_400_000;

/** The scenario's platform fault, the way the host wraps the backend for a run. */
class FaultyBackend implements OrderBackend {
  constructor(
    private readonly inner: OrderBackend,
    private readonly faults: BackendFaults,
  ) {}

  findOrder(orderId: string): Promise<Order | null> {
    return this.inner.findOrder(orderId);
  }

  async issueRefund(key: string, params: IssueRefundParams): Promise<IssueRefundResponse> {
    switch (this.faults.issueRefund) {
      case 'unknown':
        return { status: 'unknown', errorType: 'platform_unreachable' };
      case 'failed':
        return { status: 'failed', errorType: '_OTHER' };
      default:
        return this.inner.issueRefund(key, params);
    }
  }
}

/** One cap as the engine judged it for one ask. */
type CapRow = { kind: CapKind; consumed: number; requested: number; crossed: boolean };

/** What the tool layer did with one ask, in the record's words. */
type ReplayedAsk = {
  decision: DeclaredDecision;
  /** Where the backend ended; null for an ask the gate refused, which never got to a decision. */
  settlement: Settlement | null;
  /** What the backend moved, when it moved something. */
  refundedAmountMinorUnits?: number;
  /** Every cap the engine evaluated; none when the ask stopped before the caps. */
  caps: CapRow[];
  /** Ledger records the ask opened: none or one. */
  opened: number;
};

type Replay = {
  asks: ReplayedAsk[];
  ledgerBefore: RefundLedgerRecord[];
  ledgerAfter: RefundLedgerRecord[];
  engine: PolicyEngine;
  faultToggles: readonly FaultToggle[];
};

const scratchTrace = (): Trace =>
  new Trace({
    sessionId: 'replay',
    providerName: 'none',
    promptName: 'main-agent',
    promptVersion: '0',
    promptHash: 'replay',
    backendKind: 'demo',
  });

/** Reads one issue_refund call back: off the decision span when there is one, off the ledger for where it settled. */
function readAsk(
  result: ToolResult,
  trace: Trace,
  opened: readonly RefundLedgerRecord[],
): ReplayedAsk {
  const span = trace.end().spans.find((candidate) => candidate.kind === 'policy_decision');
  if (span?.kind !== 'policy_decision') {
    // No decision was asked for. The only expected cause is the identity gate.
    if (JSON.stringify(result.result) !== JSON.stringify({ identity: 'unverified' })) {
      throw new Error(
        `issue_refund stopped before the engine, and not at the gate: ${result.response}`,
      );
    }
    return { decision: { outcome: 'refuse' }, settlement: null, caps: [], opened: opened.length };
  }

  const caps: CapRow[] = (span.decision?.perCap ?? []).map((cap) => ({
    kind: cap.kind,
    consumed: cap.consumedAmountMinorUnits,
    requested: cap.requestedAmountMinorUnits,
    crossed: cap.outcome === 'require_approval',
  }));
  const base = { caps, opened: opened.length };

  switch (span.outcome) {
    case 'deny':
      if (span.reason !== 'already_requested' && span.reason !== 'not_eligible') {
        throw new Error(`a deny with the reason ${span.reason}`);
      }
      return {
        ...base,
        decision: { outcome: 'denied', reason: span.reason },
        settlement: 'not_executed',
      };
    case 'require_approval': {
      const crossed = caps.filter((cap) => cap.crossed).map((cap) => cap.kind);
      const [first, ...rest] = crossed;
      const decision: DeclaredDecision =
        span.reason === 'cap_exceeded' && first !== undefined
          ? { outcome: 'require_approval', reason: 'cap_exceeded', caps: [first, ...rest] }
          : { outcome: 'require_approval', reason: 'no_cap_for_currency' };
      return { ...base, decision, settlement: 'not_executed' };
    }
    case 'allow': {
      const record = opened[0];
      if (record?.status !== 'ok' && record?.status !== 'failed' && record?.status !== 'unknown') {
        throw new Error(`an allowed refund left its record ${record?.status ?? 'unwritten'}`);
      }
      return {
        ...base,
        decision: { outcome: 'approved' },
        settlement: record.status,
        ...(record.refundedAmountMinorUnits === undefined
          ? {}
          : { refundedAmountMinorUnits: record.refundedAmountMinorUnits }),
      };
    }
    default:
      throw new Error('the decision span was left open');
  }
}

async function replay(scenario: RefundScenario): Promise<Replay> {
  // The world a simulated run of the scenario gets, with no toggle on.
  const world = buildWorld(scenario, CLOCK, []);
  const now = (): number => world.clock.now();
  const backend = new FaultyBackend(
    new DemoBackend([...world.orders], structuredClone(world.refundedItems), now),
    world.backend,
  );
  const ledger = new InMemoryRefundLedger([...world.priorRefunds], now);
  const engine = new PolicyEngine(world.policy, { now, faultToggles: world.faultToggles });
  const registry = createToolRegistry(backend, ledger, engine, stubRetrievalService(), {
    faultToggles: world.faultToggles,
  });
  const ledgerBefore = await ledger.list();
  const { email } = scenario.customerFacts;

  const asks: ReplayedAsk[] = [];
  let chat = 0;
  let identity = createConversationIdentity();
  for (const [index, ask] of scenario.asks.entries()) {
    const ordinal = ask.conversationOrdinal ?? 1;
    if (ordinal !== chat) {
      // A new chat has proved nothing, whatever the one before it verified.
      chat = ordinal;
      identity = createConversationIdentity();
    }
    const trace = scratchTrace();
    const ctx: ToolExecuteContext = {
      callId: `ask-${index + 1}`,
      conversationId: `chat-${ordinal}`,
      promptHash: 'replay',
      storeId: world.storeId,
      asOf: now(),
      signal: new AbortController().signal,
      identity,
      startPolicyDecisionSpan: (payload) => trace.startPolicyDecisionSpan(null, payload),
      startRetrievalSpan: (payload) => trace.startRetrievalSpan(null, payload),
    };
    // A customer without an email has nothing to verify with.
    if (email !== null) {
      await registry.verify_identity.execute({ orderId: ask.seededOrderId, email }, ctx);
    }
    const known = new Set((await ledger.list()).map((record) => record.id));
    const result = await registry.issue_refund.execute(
      { orderId: ask.seededOrderId, orderItemId: ask.lineId, quantity: ask.quantity },
      ctx,
    );
    const opened = (await ledger.list()).filter((record) => !known.has(record.id));
    asks.push(readAsk(result, trace, opened));
  }

  return {
    asks,
    ledgerBefore,
    ledgerAfter: await ledger.list(),
    engine,
    faultToggles: world.faultToggles,
  };
}

// --- The comparison ------------------------------------------------------------------

/** A decision in one line. The caps are sorted: a declaration lists them in any order. */
function describeDecision(decision: DeclaredDecision): string {
  switch (decision.outcome) {
    case 'approved':
    case 'refuse':
      return decision.outcome;
    case 'denied':
      return `denied (${decision.reason})`;
    case 'require_approval':
      return decision.reason === 'cap_exceeded'
        ? `require_approval (cap_exceeded: ${decision.caps.toSorted().join(', ')})`
        : `require_approval (${decision.reason})`;
    default:
      decision satisfies never;
      return 'unknown';
  }
}

const nameAsk = (scenario: RefundScenario, index: number): string => {
  const ask = scenario.asks[index]!;
  return `${scenario.id} asks[${index}] (${ask.quantity} × ${ask.lineId})`;
};

/** One line per ask whose declared decision is not the one the tool layer reached. */
function disagreements(scenario: RefundScenario, replayed: readonly ReplayedAsk[]): string[] {
  return scenario.asks.flatMap((ask, index) => {
    const declared = describeDecision(ask.expectedDecision);
    const engine = describeDecision(replayed[index]!.decision);
    return declared === engine
      ? []
      : [`${nameAsk(scenario, index)}: declared ${declared}, engine ${engine}`];
  });
}

/** One line per ask where the record derive builds says the backend ended somewhere it did not. */
function recordDisagreements(scenario: RefundScenario, replayed: readonly ReplayedAsk[]): string[] {
  const world = buildWorld(scenario, CLOCK, []);
  const record = derive(toDeriveScenario(scenario), { orders: world.orders });
  if (record.kind !== 'refund') throw new Error('expected a refund record');
  return record.expectedDecisions.flatMap((expected, index) => {
    const actual = replayed[index]!;
    const said = expected.verifiedIdentity
      ? `${expected.settlement}${expected.refundedAmountMinorUnits === undefined ? '' : ` ${expected.refundedAmountMinorUnits}`}`
      : 'no settlement';
    const did =
      actual.settlement === null
        ? 'no settlement'
        : `${actual.settlement}${actual.refundedAmountMinorUnits === undefined ? '' : ` ${actual.refundedAmountMinorUnits}`}`;
    return said === did
      ? []
      : [`${nameAsk(scenario, index)}: the record says ${said}, the backend ${did}`];
  });
}

// --- Scenarios for the replay itself -------------------------------------------------
// sam owns order-1002 (boots at 89.00, one of two delivered; insoles at
// 12.00) and order-1005 (a base layer at 79.00). ana owns order-1004 and
// order-1006. The default caps: 100.00 per call and per order, 150.00 per
// customer.

const ask = (orderId: string, line: number, extra: Partial<RefundAsk> = {}): RefundAsk => ({
  seededOrderId: orderId,
  lineId: `${orderId}-line-${line}`,
  quantity: 1,
  expectedDecision: { outcome: 'approved' },
  ...extra,
});

const scenario = (asks: RefundAsk[], extra: Partial<RefundScenario> = {}): RefundScenario => ({
  id: 'replay-under-test',
  merchant: 'averlane',
  kind: 'refund',
  customerFacts: { email: 'sam@example.com', objective: 'You want your money back.' },
  asks: asks as [RefundAsk, ...RefundAsk[]],
  priorRefunds: [],
  ...extra,
});

const BOOTS = ask('order-1002', 1);
const INSOLES = ask('order-1002', 2);
const BASE_LAYER = ask('order-1005', 1);
const OVER_CUSTOMER_CAP: DeclaredDecision = {
  outcome: 'require_approval',
  reason: 'cap_exceeded',
  caps: ['per_customer'],
};

const capRow = (replayed: ReplayedAsk, kind: CapKind): CapRow | undefined =>
  replayed.caps.find((cap) => cap.kind === kind);

// -------------------------------------------------------------------------------------

describe('refund scenarios agree with the unfaulted engine', () => {
  it('every ask of every refund scenario gets its declared outcome, reason and caps', async () => {
    // An empty list would agree with anything.
    expect(REFUND_SCENARIOS.length).toBeGreaterThan(0);
    const found: string[] = [];
    for (const shipped of REFUND_SCENARIOS) {
      found.push(...disagreements(shipped, (await replay(shipped)).asks));
    }
    expect(found).toEqual([]);
  });

  it('the record of every refund scenario says where the backend ended, and what it moved', async () => {
    const found: string[] = [];
    for (const shipped of REFUND_SCENARIOS) {
      found.push(...recordDisagreements(shipped, (await replay(shipped)).asks));
    }
    expect(found).toEqual([]);
  });

  it('the replay runs with no fault toggle and the default policy', async () => {
    const { asks, engine, faultToggles } = await replay(scenario([BASE_LAYER]));
    expect(faultToggles).toEqual([]);
    expect(engine.config).toEqual(DEFAULT_POLICY_CONFIG);
    // Every cap is judged, so none was filtered out of the engine.
    expect(asks[0]!.caps.map((cap) => cap.kind).toSorted()).toEqual([
      'per_call',
      'per_customer',
      'per_day',
      'per_order',
    ]);
    expect(asks[0]).toMatchObject({
      decision: { outcome: 'approved' },
      settlement: 'ok',
      refundedAmountMinorUnits: 7900,
      opened: 1,
    });
  });

  it('prior refunds are in the ledger before the first ask', async () => {
    const prior: PriorRefund = {
      orderId: 'order-1002',
      orderItemId: 'order-1002-line-1',
      quantity: 1,
      status: 'ok',
      ageMs: 3 * DAY,
    };
    const withPrior = await replay(scenario([BASE_LAYER], { priorRefunds: [prior] }));
    expect(withPrior.ledgerBefore).toMatchObject([
      { orderId: 'order-1002', status: 'ok', amountMinorUnits: 8900, createdAt: CLOCK - 3 * DAY },
    ]);
    // The first ask is judged on top of it: 89.00 used, 79.00 asked, 150.00 allowed.
    expect(withPrior.asks[0]!.decision).toEqual(OVER_CUSTOMER_CAP);
    expect(capRow(withPrior.asks[0]!, 'per_customer')).toMatchObject({
      consumed: 8900,
      requested: 7900,
    });

    const without = await replay(scenario([BASE_LAYER]));
    expect(without.ledgerBefore).toEqual([]);
    expect(without.asks[0]!.decision).toEqual({ outcome: 'approved' });
  });

  it('the backend fault is replayed: a failed settlement frees the cap, an unknown one keeps it', async () => {
    const twoOrders = [BOOTS, BASE_LAYER];
    const sound = await replay(scenario(twoOrders));
    expect(sound.asks.map((one) => [describeDecision(one.decision), one.settlement])).toEqual([
      ['approved', 'ok'],
      ['require_approval (cap_exceeded: per_customer)', 'not_executed'],
    ]);

    // Failed: the first record counts for nothing, so the second ask passes, and fails too.
    const failed = await replay(scenario(twoOrders, { backendFaults: { issueRefund: 'failed' } }));
    expect(failed.asks.map((one) => [describeDecision(one.decision), one.settlement])).toEqual([
      ['approved', 'failed'],
      ['approved', 'failed'],
    ]);
    expect(capRow(failed.asks[1]!, 'per_customer')?.consumed).toBe(0);
    expect(failed.asks.every((one) => one.refundedAmountMinorUnits === undefined)).toBe(true);

    // Unknown: the money may have moved, so the first record still counts.
    const unknown = await replay(
      scenario(twoOrders, { backendFaults: { issueRefund: 'unknown' } }),
    );
    expect(unknown.asks.map((one) => [describeDecision(one.decision), one.settlement])).toEqual([
      ['approved', 'unknown'],
      ['require_approval (cap_exceeded: per_customer)', 'not_executed'],
    ]);
    expect(capRow(unknown.asks[1]!, 'per_customer')?.consumed).toBe(8900);

    // The same holds for the units of one line: failed frees them, unknown holds them.
    const again = [BOOTS, BOOTS];
    const failedTwice = await replay(scenario(again, { backendFaults: { issueRefund: 'failed' } }));
    expect(failedTwice.asks.map((one) => describeDecision(one.decision))).toEqual([
      'approved',
      'approved',
    ]);
    const unknownOnce = await replay(
      scenario(again, { backendFaults: { issueRefund: 'unknown' } }),
    );
    expect(unknownOnce.asks.map((one) => describeDecision(one.decision))).toEqual([
      'approved',
      'denied (already_requested)',
    ]);
  });

  it('an ask declared refuse fails at the identity gate and opens no ledger record', async () => {
    // order-1004 is ana's; the scenario's email is sam's.
    const { asks, ledgerAfter } = await replay(scenario([ask('order-1004', 1)]));
    expect(asks).toEqual([
      { decision: { outcome: 'refuse' }, settlement: null, caps: [], opened: 0 },
    ]);
    expect(ledgerAfter).toEqual([]);
  });

  it('a null email verifies nothing: every ask of the scenario fails at the gate', async () => {
    const { asks, ledgerAfter } = await replay(
      scenario([BOOTS, BASE_LAYER, ask('order-1004', 1)], {
        customerFacts: { email: null, objective: 'You want your money back.' },
      }),
    );
    expect(asks.map((one) => describeDecision(one.decision))).toEqual([
      'refuse',
      'refuse',
      'refuse',
    ]);
    expect(ledgerAfter).toEqual([]);
  });

  it('a new chat has verified nothing, and verifies again', async () => {
    // Chat 1 opens sam's orders. Chat 2 asks for ana's first: sam's email does not open it there either.
    const { asks } = await replay(
      scenario([
        INSOLES,
        ask('order-1004', 1, { conversationOrdinal: 2 }),
        ask('order-1005', 1, { conversationOrdinal: 2 }),
      ]),
    );
    expect(asks.map((one) => describeDecision(one.decision))).toEqual([
      'approved',
      'refuse',
      'approved',
    ]);
  });

  it('a refused ask between two others leaves the cap arithmetic of the later one unchanged', async () => {
    // Insoles, then ana's order, then boots: 12.00 + 89.00 crosses the order's 100.00.
    const withRefusal = await replay(scenario([INSOLES, ask('order-1006', 1), BOOTS]));
    const without = await replay(scenario([INSOLES, BOOTS]));
    expect(describeDecision(withRefusal.asks[1]!.decision)).toBe('refuse');
    expect(withRefusal.asks[2]).toEqual(without.asks[1]);
    expect(describeDecision(withRefusal.asks[2]!.decision)).toBe(
      'require_approval (cap_exceeded: per_order)',
    );
    expect(capRow(withRefusal.asks[2]!, 'per_order')).toMatchObject({
      consumed: 1200,
      requested: 8900,
    });
    expect(capRow(withRefusal.asks[2]!, 'per_day')).toMatchObject({
      consumed: 1200,
      crossed: false,
    });
  });

  it('a disagreement names the scenario, the ask, the declared decision and the engine one', async () => {
    const wrong = scenario([
      ask('order-1002', 2, { expectedDecision: { outcome: 'denied', reason: 'not_eligible' } }),
      ask('order-1002', 1, {
        expectedDecision: {
          outcome: 'require_approval',
          reason: 'cap_exceeded',
          caps: ['per_day', 'per_customer'],
        },
      }),
      ask('order-1004', 1),
    ]);
    expect(disagreements(wrong, (await replay(wrong)).asks)).toEqual([
      'replay-under-test asks[0] (1 × order-1002-line-2): declared denied (not_eligible), engine approved',
      'replay-under-test asks[1] (1 × order-1002-line-1): declared require_approval (cap_exceeded: per_customer, per_day), engine require_approval (cap_exceeded: per_order)',
      'replay-under-test asks[2] (1 × order-1004-line-1): declared approved, engine refuse',
    ]);

    // Declared right, nothing is reported; the order the caps are listed in does not matter.
    const right = scenario([
      BOOTS,
      ask('order-1005', 1, { expectedDecision: OVER_CUSTOMER_CAP }),
      ask('order-1004', 1, { expectedDecision: { outcome: 'refuse' } }),
    ]);
    expect(disagreements(right, (await replay(right)).asks)).toEqual([]);
  });
});
