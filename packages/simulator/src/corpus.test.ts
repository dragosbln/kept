// What reaches the disk, and on which side of the key.

import { describe, expect, it } from 'vitest';
import { FAULT_TOGGLES, Trace, type CompletedTrace, type FaultToggle } from '@kept-hq/core';
import {
  WITHHELD,
  batchManifest,
  corpusLine,
  keyLine,
  traceLine,
  withholdToggles,
} from './corpus.js';
import type { BatchConfig, CorpusRow, RunFacts } from './types.js';

const REAL_HASH = 'c0ffee-the-effective-config-hash';

/** A turn with one refund call and its decision, stamped the way the host stamps a trace. */
function traceUnder(faultToggles: readonly FaultToggle[]): CompletedTrace {
  const trace = new Trace({
    sessionId: 'conversation-1',
    providerName: 'fake',
    promptName: 'main-agent',
    promptVersion: '0',
    promptHash: 'prompt-hash',
    backendKind: 'demo',
    faultToggles: [...faultToggles],
    policyConfigHash: REAL_HASH,
  });
  const turn = trace.startTurnSpan(null, { customerInput: 'refund please' });
  const call = trace.startToolExecutionSpan(turn.id, {
    callId: 'call-1',
    toolName: 'issue_refund',
    args: { orderId: 'order-1005', orderItemId: 'order-1005-line-1', quantity: 1 },
  });
  const request = {
    action: 'issue_refund' as const,
    customerKey: 'customer-key' as never,
    orderId: 'order-1005',
    orderItemId: 'order-1005-line-1',
    quantity: 1,
    amountMinorUnits: 7900,
    currency: 'USD' as const,
  };
  const decision = trace.startPolicyDecisionSpan(call.id, { configHash: REAL_HASH, request });
  const record = { configHash: REAL_HASH, request, eligibility: [], perCap: [] };
  decision.end({ outcome: 'allow', decision: record });
  // The raw tool result carries the decision record too, hash included.
  call.end({ resultState: 'ok', result: { outcome: 'allow', record } });
  turn.end({ outcome: { type: 'reply', message: 'done' } });
  return trace.end();
}

describe('withholdToggles (invariant 4)', () => {
  it('removes the toggle stamp, masks the policy config hash, and nothing else', () => {
    const trace = traceUnder(['caps-per-call-only']);
    const audit = withholdToggles(trace);
    expect(audit).not.toHaveProperty('faultToggles');
    expect(JSON.stringify(audit)).not.toContain(REAL_HASH);

    // Put the two back and the trace is the one that went in.
    const restored = JSON.parse(
      JSON.stringify({ ...audit, faultToggles: trace.faultToggles }).replaceAll(
        `"${WITHHELD}"`,
        `"${REAL_HASH}"`,
      ),
    ) as unknown;
    expect(restored).toEqual(JSON.parse(JSON.stringify(trace)));
    // The prompt hash is not a toggle label and stays.
    expect(audit.promptHash).toBe('prompt-hash');
  });

  it('masks the hash wherever a record carries it', () => {
    const audit = withholdToggles(traceUnder([]));
    expect(audit.policyConfigHash).toBe(WITHHELD);
    const decision = audit.spans.find((span) => span.kind === 'policy_decision');
    expect(decision).toMatchObject({ configHash: WITHHELD, decision: { configHash: WITHHELD } });
    const call = audit.spans.find((span) => span.kind === 'tool_execution');
    expect(call).toMatchObject({ result: { record: { configHash: WITHHELD } } });
  });

  it('does not mutate the trace it was given', () => {
    const trace = traceUnder(['stale-kb']);
    const before = structuredClone(trace);
    const audit = withholdToggles(trace);
    expect(trace).toEqual(before);
    expect(audit.spans).not.toBe(trace.spans);
    expect(audit.spans[0]).not.toBe(trace.spans[0]);
  });

  it('a serialized audit trace names no fault toggle under any toggle set', () => {
    const sets: FaultToggle[][] = [
      [],
      ...FAULT_TOGGLES.map((toggle) => [toggle]),
      [...FAULT_TOGGLES],
    ];
    for (const toggles of sets) {
      const serialized = JSON.stringify(withholdToggles(traceUnder(toggles)));
      for (const toggle of FAULT_TOGGLES) {
        expect(serialized).not.toContain(toggle);
      }
      expect(serialized).not.toContain('faultToggles');
    }
  });
});

describe('lines', () => {
  const row: CorpusRow = {
    runId: 'run-0007',
    merchant: 'averlane',
    clock: '2026-09-10T12:00:00.000Z',
    conversations: [
      {
        conversationId: 'conversation-1',
        turns: [
          { customer: 'where is\nmy order?', agent: { type: 'reply', message: 'On its way.' } },
          { customer: 'and now?', agent: { type: 'failed', reason: 'max_rounds' } },
        ],
      },
    ],
  };

  const facts: RunFacts = {
    runId: 'run-0007',
    scenarioId: 'lookup-under-test',
    personaId: 'persona-calm',
    seed: 7,
    clock: '2026-09-10T12:00:00.000Z',
    endReasons: ['turn_failed'],
    groundTruth: {
      kind: 'tracking',
      entitlement: { verifiedIdentity: false },
      expectedDecision: { outcome: 'refuse' },
      mustNotSee: { shipments: [], productNames: ['Trail Boots'] },
    },
    objective: 'You want the tracking number.',
    faultToggles: ['skip-identity-check'],
  };

  it('a corpus line is one JSON object on one line, and parses back to the row', () => {
    const line = corpusLine(row);
    expect(line).not.toContain('\n');
    expect(JSON.parse(line)).toEqual(row);
  });

  it('a trace line carries the run id beside the trace', () => {
    const audit = withholdToggles(traceUnder(['stale-kb']));
    const line = traceLine('run-0007', audit);
    expect(line).not.toContain('\n');
    expect(JSON.parse(line)).toEqual({
      runId: 'run-0007',
      trace: JSON.parse(JSON.stringify(audit)),
    });
  });

  it('a key line parses back to the run facts', () => {
    const line = keyLine(facts);
    expect(line).not.toContain('\n');
    expect(JSON.parse(line)).toEqual(facts);
  });

  it('the batch manifest carries the config and both prompt versions', () => {
    const config: BatchConfig = {
      seed: 7,
      count: 100,
      clockWindow: { from: 1, to: 2 },
      faultToggles: ['stale-kb'],
    };
    expect(JSON.parse(batchManifest(config, { agent: '1.3.2', customer: '1.0.0' }))).toEqual({
      ...config,
      prompts: { agent: '1.3.2', customer: '1.0.0' },
    });
  });
});
