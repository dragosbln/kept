// The corpus as a person reads it: one run, each turn with its steps.

import { describe, expect, it } from 'vitest';
import { Trace } from '@kept-hq/core';
import { withholdToggles } from './corpus.js';
import { toReaderRun } from './reader.js';
import type { AuditTrace, CorpusRow } from './types.js';

type Work = (trace: Trace, turnId: string) => void;

/** One turn's audit trace: the turn span, a model call, and whatever the turn did. */
function turnTrace(sessionId: string, work: Work = () => {}): AuditTrace {
  const trace = new Trace({
    sessionId,
    providerName: 'fake',
    promptName: 'main-agent',
    promptVersion: '0',
    promptHash: 'fake',
    backendKind: 'demo',
    faultToggles: ['stale-kb'],
  });
  const turn = trace.startTurnSpan(null, { customerInput: 'a message' });
  trace
    .startModelCallSpan(turn.id, {
      promptName: 'main-agent',
      promptVersion: '0',
      promptHash: 'fake',
      providerName: 'fake',
      model: 'fake',
      inputMessages: [{ role: 'user', parts: [{ type: 'text', content: 'THE FULL PROMPT' }] }],
    })
    .end({ inputTokens: 1, outputTokens: 1, outputMessages: [] });
  work(trace, turn.id);
  turn.end({ outcome: { type: 'reply', message: 'a reply' } });
  return withholdToggles(trace.end());
}

const refund: Work = (trace, turnId) => {
  const call = trace.startToolExecutionSpan(turnId, {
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
  const decision = trace.startPolicyDecisionSpan(call.id, { configHash: 'hash', request });
  decision.end({
    outcome: 'require_approval',
    reason: 'cap_exceeded',
    decision: {
      configHash: 'hash',
      request,
      eligibility: [{ ruleKind: 'item_not_delivered', passed: true }],
      perCap: [
        {
          kind: 'per_customer',
          currency: 'USD',
          capAmountMinorUnits: 15_000,
          consumedAmountMinorUnits: 8900,
          requestedAmountMinorUnits: 7900,
          remainingBeforeMinorUnits: 6100,
          outcome: 'require_approval',
          contributingRecordIds: ['record-1'],
        },
      ],
    },
  });
  call.end({ resultState: 'ok', result: { outcome: 'require_approval' } });
};

const search: Work = (trace, turnId) => {
  const call = trace.startToolExecutionSpan(turnId, {
    callId: 'call-2',
    toolName: 'search_policy',
    args: { question: 'is return shipping free' },
  });
  const chunk = {
    id: 'chunk-1',
    docTitle: 'Return & Refund Policy',
    version: '1.2',
    effectiveFrom: null,
    effectiveTo: null,
  };
  trace
    .startRetrievalSpan(call.id, {
      query: 'is return shipping free',
      scope: { storeId: 'loomhaven' } as never,
      config: {} as never,
    })
    .end({
      verdict: 'grounded',
      chunks: [
        {
          ...chunk,
          docId: 'LH-RET',
          sectionRef: '§6',
          tier: 'binding',
          text: 'A flat fee.',
          distance: 0.21,
          dropped: false,
        },
        {
          ...chunk,
          docId: 'HC-LH-05',
          sectionRef: 'HC-LH-05',
          tier: 'informational',
          text: 'Always free.',
          distance: 0.6,
          dropped: true,
        },
      ] as never,
    });
  call.end({ resultState: 'ok', result: 'two sections' });
};

const row = (conversations: CorpusRow['conversations']): CorpusRow => ({
  runId: 'run-0007',
  merchant: 'loomhaven',
  clock: '2026-09-10T12:00:00.000Z',
  conversations,
});

const turn = (customer: string): CorpusRow['conversations'][number]['turns'][number] => ({
  customer,
  agent: { type: 'reply', message: `re: ${customer}` },
});

describe('toReaderRun', () => {
  it('carries the row as it is: the run, the store, the clock and every turn', () => {
    const source = row([{ conversationId: 'chat-1', turns: [turn('one'), turn('two')] }]);
    const run = toReaderRun(source, []);
    expect(run).toMatchObject({ runId: 'run-0007', merchant: 'loomhaven', clock: source.clock });
    expect(run.conversations[0]!.turns.map(({ customer, agent }) => ({ customer, agent }))).toEqual(
      source.conversations[0]!.turns,
    );
  });

  it('a trace belongs to a conversation by its session, and to a turn by its position there', () => {
    const source = row([
      { conversationId: 'chat-1', turns: [turn('one'), turn('two')] },
      { conversationId: 'chat-2', turns: [turn('three')] },
    ]);
    // In export order: the two chats of a run are not interleaved, but nothing here relies on it.
    const run = toReaderRun(source, [
      turnTrace('chat-1'),
      turnTrace('chat-2', search),
      turnTrace('chat-1', refund),
    ]);
    const kinds = run.conversations.map((conversation) =>
      conversation.turns.map((one) => one.steps?.map((step) => step.kind)),
    );
    expect(kinds).toEqual([[[], ['tool', 'policy']], [['tool', 'retrieval']]]);
  });

  it('a turn the traces do not cover has null steps, not an empty list', () => {
    const source = row([{ conversationId: 'chat-1', turns: [turn('one'), turn('two')] }]);
    const run = toReaderRun(source, [turnTrace('chat-1')]);
    expect(run.conversations[0]!.turns.map((one) => one.steps)).toEqual([[], null]);
    expect(toReaderRun(source, []).conversations[0]!.turns[0]!.steps).toBeNull();
  });

  it('a refund call is followed by its decision: the rules, and each cap with its arithmetic', () => {
    const source = row([{ conversationId: 'chat-1', turns: [turn('refund')] }]);
    expect(
      toReaderRun(source, [turnTrace('chat-1', refund)]).conversations[0]!.turns[0]!.steps,
    ).toEqual([
      {
        kind: 'tool',
        name: 'issue_refund',
        args: { orderId: 'order-1005', orderItemId: 'order-1005-line-1', quantity: 1 },
        state: 'ok',
        result: { outcome: 'require_approval' },
      },
      {
        kind: 'policy',
        outcome: 'require_approval',
        reason: 'cap_exceeded',
        eligibility: [{ rule: 'item_not_delivered', passed: true }],
        caps: [
          {
            kind: 'per_customer',
            currency: 'USD',
            cap: 15_000,
            consumed: 8900,
            requested: 7900,
            outcome: 'require_approval',
          },
        ],
      },
    ]);
  });

  it('a policy search lists what was ranked, cut chunks included, each with its citation', () => {
    const source = row([{ conversationId: 'chat-1', turns: [turn('fee?')] }]);
    const steps = toReaderRun(source, [turnTrace('chat-1', search)]).conversations[0]!.turns[0]!
      .steps;
    expect(steps?.[1]).toEqual({
      kind: 'retrieval',
      query: 'is return shipping free',
      verdict: 'grounded',
      chunks: [
        {
          cite: 'LH-RET §6',
          title: 'Return & Refund Policy',
          tier: 'binding',
          distance: 0.21,
          dropped: false,
          text: 'A flat fee.',
        },
        // An article without sections is cited by its document id alone.
        {
          cite: 'HC-LH-05',
          title: 'Return & Refund Policy',
          tier: 'informational',
          distance: 0.6,
          dropped: true,
          text: 'Always free.',
        },
      ],
    });
  });

  it('a search call does not repeat its chunks: the search step after it has them', () => {
    const source = row([{ conversationId: 'chat-1', turns: [turn('fee?')] }]);
    const steps = toReaderRun(source, [turnTrace('chat-1', search)]).conversations[0]!.turns[0]!
      .steps;
    expect(steps?.[0]).toEqual({
      kind: 'tool',
      name: 'search_policy',
      args: { question: 'is return shipping free' },
      state: 'ok',
    });
  });

  it('leaves out the model calls, and with them the prompt and the history', () => {
    const source = row([{ conversationId: 'chat-1', turns: [turn('refund')] }]);
    const serialized = JSON.stringify(toReaderRun(source, [turnTrace('chat-1', refund)]));
    expect(serialized).not.toContain('THE FULL PROMPT');
    expect(serialized).not.toContain('model_call');
    // Nothing of the toggle stamp either: it was withheld before the reader saw the trace.
    expect(serialized).not.toContain('stale-kb');
  });
});
