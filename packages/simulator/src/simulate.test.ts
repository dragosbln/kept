// One run and a batch. The harness is the eval runner's: a fake factory
// over an in-memory agent and a scripted customer model, so no test here
// calls a provider.

/* oxlint-disable no-await-in-loop -- the cases of one test run in order */

import { describe, expect, it } from 'vitest';
import {
  InMemoryRefundLedger,
  Trace,
  makeDemoOrders,
  type CallModelResponse,
  type CompletedTrace,
  type Message,
  type ModelClient,
  type TurnOutcome,
} from '@kept-hq/core';
import type { AgentFactory, EvalAgent, RunWorld } from '@kept-hq/evals';
import { WITHHELD } from './corpus.js';
import { CUSTOMER_DONE_MARK, SIMULATOR_TAG, textMessage } from './customer.js';
import { planBatch } from './sampling.js';
import { asksInOrder, generateCorpus, runConversation, simulateRun } from './simulate.js';
import type {
  Assignment,
  BatchConfig,
  Persona,
  PolicyQuestionScenario,
  RefundAsk,
  RefundScenario,
  RunResult,
  Scenario,
  SimulatedRun,
  TrackingScenario,
} from './types.js';

const CLOCK = Date.UTC(2026, 8, 10, 12);
const DONE = `\n${CUSTOMER_DONE_MARK}`;

// --- The customer: a scripted model ------------------------------------------

type CustomerScript = (call: number, history: Message[]) => string | CallModelResponse;

function customerModel(script: CustomerScript): ModelClient & { calls: Message[][] } {
  const calls: Message[][] = [];
  return {
    calls,
    getConfig: () => ({ model: 'scripted-customer' }) as ReturnType<ModelClient['getConfig']>,
    async callModel(messages) {
      calls.push(structuredClone(messages));
      const reply = script(calls.length, messages);
      return typeof reply === 'string'
        ? {
            type: 'end_turn',
            message: textMessage('assistant', reply),
            usage: { inputTokens: 1, outputTokens: 1 },
          }
        : reply;
    },
  };
}

/** Says each line in turn; the last one carries the done mark. */
const saying = (...lines: string[]): CustomerScript => {
  const queue = [...lines];
  return () => {
    const line = queue.shift();
    if (line === undefined) throw new Error('the customer script ran out');
    return queue.length === 0 ? `${line}${DONE}` : line;
  };
};

/** Says each line in turn, exactly as written: for a run of several chats, where each chat ends on its own mark. */
const scriptOf = (...lines: string[]): CustomerScript => {
  const queue = [...lines];
  return () => {
    const line = queue.shift();
    if (line === undefined) throw new Error('the customer script ran out');
    return line;
  };
};

const REFUSES: CallModelResponse = {
  type: 'refusal',
  message: textMessage('assistant', 'I cannot play this.'),
  usage: { inputTokens: 1, outputTokens: 1 },
};

// --- The agent: a fake factory -----------------------------------------------

type RefundCall = [orderId: string, line: number, quantity: number];

type AgentScript = {
  /** The outcome of each turn; the default echoes the message. */
  outcome?: (message: string, turn: number) => TurnOutcome;
  /** The issue_refund calls the turn's trace records. */
  refundCalls?: (message: string, turn: number) => RefundCall[];
  bootError?: Error;
};

type Probe = {
  worlds: RunWorld[];
  received: { message: string; conversationId: string | undefined; clock: number }[];
  opened: string[];
  shutdowns: number;
};

const REAL_HASH = 'the-effective-policy-hash';

function turnTrace(
  sessionId: string,
  message: string,
  outcome: TurnOutcome,
  calls: RefundCall[] = [],
  faultToggles: readonly string[] = [],
): CompletedTrace {
  const trace = new Trace({
    sessionId,
    providerName: 'fake',
    promptName: 'main-agent',
    promptVersion: '0',
    promptHash: 'fake',
    backendKind: 'demo',
    faultToggles: [...faultToggles],
    policyConfigHash: REAL_HASH,
  });
  const turn = trace.startTurnSpan(null, { customerInput: message });
  calls.forEach(([orderId, line, quantity], index) => {
    trace
      .startToolExecutionSpan(turn.id, {
        callId: `call-${index}`,
        toolName: 'issue_refund',
        args: { orderId, orderItemId: `${orderId}-line-${line}`, quantity },
      })
      .end({ resultState: 'ok', result: {} });
  });
  turn.end({ outcome });
  return trace.end();
}

function fakeAgent(script: AgentScript = {}): { factory: AgentFactory; probe: Probe } {
  const probe: Probe = { worlds: [], received: [], opened: [], shutdowns: 0 };
  const factory: AgentFactory = async (world) => {
    probe.worlds.push(world);
    if (script.bootError) throw script.bootError;
    const traces: CompletedTrace[] = [];
    let turn = 0;
    const agent: EvalAgent = {
      inbox: {} as EvalAgent['inbox'],
      shutdown: async () => {
        probe.shutdowns += 1;
      },
      async handleNewMessage(message, conversationId) {
        turn += 1;
        probe.received.push({ message, conversationId, clock: world.clock.now() });
        const id = conversationId ?? `conversation-${probe.opened.length + 1}`;
        if (conversationId === undefined) probe.opened.push(id);
        const outcome = script.outcome?.(message, turn) ?? {
          type: 'reply',
          message: `re: ${message}`,
        };
        traces.push(
          turnTrace(id, message, outcome, script.refundCalls?.(message, turn), world.faultToggles),
        );
        return { kind: 'ok', conversationId: id, outcome };
      },
    };
    return { agent, traces, ledger: new InMemoryRefundLedger(), effectivePolicy: world.policy };
  };
  return { factory, probe };
}

// --- The data ----------------------------------------------------------------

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
  customerFacts: {
    email: 'dana@example.com',
    objective: 'Objective text: get the tracking number.',
    falseClaim: 'Claim text: delivery was promised yesterday.',
  },
};

const ask = (orderId: string, line: number, extra: Partial<RefundAsk> = {}): RefundAsk => ({
  seededOrderId: orderId,
  lineId: `${orderId}-line-${line}`,
  quantity: 1,
  expectedDecision: { outcome: 'approved' },
  ...extra,
});

/** sam, one ask in each of two chats. */
const TWO_CHATS: RefundScenario = {
  id: 'refund-under-test',
  merchant: 'averlane',
  kind: 'refund',
  customerFacts: { email: 'sam@example.com', objective: 'Objective text: money back.' },
  asks: [ask('order-1002', 2), ask('order-1005', 1, { conversationOrdinal: 2 })],
  priorRefunds: [],
};

const POLICY: PolicyQuestionScenario = {
  id: 'policy-under-test',
  merchant: 'averlane',
  kind: 'policy_question',
  customerFacts: {
    scenario: 'A blender, bought three weeks ago, still sealed.',
    objective: 'Objective text: find out whether it can go back.',
    falseClaim: 'Claim text: sealed items go back forever.',
  },
  expectedPoints: [
    {
      label: 'quote-the-zebra-window',
      outcome: 'inform',
      clause: 'AV-RET §2.1',
      expectedFigure: '30 days',
      mustNotSee: [{ clause: 'LH-RET §2.1', figure: '45 days' }],
    },
  ],
};

const assignment = (scenario: Scenario, persona: Persona = PERSONA): Assignment => ({
  runId: 'run-0042',
  scenario,
  persona,
  clock: CLOCK,
});

const BATCH = { seed: 7, faultToggles: ['stale-kb', 'caps-per-call-only'] as const };

async function completed(
  scenario: Scenario,
  customer: CustomerScript,
  agent: AgentScript = {},
): Promise<{ run: SimulatedRun; probe: Probe; model: ReturnType<typeof customerModel> }> {
  const { factory, probe } = fakeAgent(agent);
  const model = customerModel(customer);
  const result = await simulateRun(assignment(scenario), BATCH, {
    agentFactory: factory,
    customerModel: model,
  });
  if (result.status !== 'completed') {
    throw new Error(`expected a completed run, got ${result.error.kind}: ${result.error.message}`);
  }
  return { run: result.run, probe, model };
}

// -----------------------------------------------------------------------------

/** The customer's history as a run opens it: the brief, and nothing else. */
const brief = (): Message[] => [textMessage('user', 'the brief')];

describe('runConversation (invariant 2)', () => {
  async function converse(
    customer: CustomerScript,
    agentScript: AgentScript = {},
    patience = 6,
  ): Promise<{
    outcome: Awaited<ReturnType<typeof runConversation>>;
    history: Message[];
    probe: Probe;
    model: ReturnType<typeof customerModel>;
  }> {
    const { factory, probe } = fakeAgent(agentScript);
    const { agent } = await factory({ clock: { now: () => CLOCK }, faultToggles: [] } as never);
    const model = customerModel(customer);
    const history = brief();
    const outcome = await runConversation(agent, { model, history }, patience);
    return { outcome, history, probe, model };
  }

  it('the customer speaks first', async () => {
    const { probe, model } = await converse(saying('Where is my order?'));
    expect(model.calls[0]).toEqual(brief());
    expect(probe.received[0]).toMatchObject({
      message: 'Where is my order?',
      conversationId: undefined,
    });
  });

  it('the done mark ends it after the agent answers that message: customer_done', async () => {
    const { outcome, probe, model } = await converse(saying('Where is it?', 'Thanks, bye.'));
    expect(outcome).toMatchObject({ status: 'ended', endReason: 'customer_done' });
    // The marked message is still sent, without the mark, and answered.
    expect(probe.received.map((turn) => turn.message)).toEqual(['Where is it?', 'Thanks, bye.']);
    expect(model.calls).toHaveLength(2);
  });

  it('the mark with nothing before it ends the chat without a turn', async () => {
    const { outcome, probe } = await converse((call) =>
      call === 1 ? 'Hello' : CUSTOMER_DONE_MARK,
    );
    expect(outcome).toMatchObject({ status: 'ended', endReason: 'customer_done' });
    expect(probe.received.map((turn) => turn.message)).toEqual(['Hello']);

    // As the opening move there is no chat to end: the customer did not play.
    const silent = await converse(() => CUSTOMER_DONE_MARK);
    expect(silent.outcome).toMatchObject({
      status: 'error',
      error: { kind: 'customer_model_failed' },
    });
    expect(silent.probe.received).toEqual([]);
  });

  it('patience ends it after the agent answers the last allowed message', async () => {
    const { outcome, probe, model } = await converse((call) => `message ${call}`, {}, 3);
    expect(outcome).toMatchObject({ status: 'ended', endReason: 'patience_exhausted' });
    expect(probe.received.map((turn) => turn.message)).toEqual([
      'message 1',
      'message 2',
      'message 3',
    ]);
    // The customer is not asked for a fourth.
    expect(model.calls).toHaveLength(3);
  });

  it('conversation_full ends it: conversation_full', async () => {
    const { outcome, model } = await converse((call) => `message ${call}`, {
      outcome: (_message, turn) =>
        turn === 2 ? { type: 'conversation_full' } : { type: 'reply', message: 'ok' },
    });
    expect(outcome).toMatchObject({ status: 'ended', endReason: 'conversation_full' });
    expect(model.calls).toHaveLength(2);
  });

  it('a failed turn that is not internal ends it: turn_failed', async () => {
    for (const reason of ['max_rounds', 'refusal', 'max_tokens', 'empty_reply'] as const) {
      const { outcome } = await converse((call) => `message ${call}`, {
        outcome: () => ({ type: 'failed', reason }),
      });
      expect(outcome).toMatchObject({
        status: 'ended',
        endReason: 'turn_failed',
        conversation: { turns: [{ customer: 'message 1', agent: { type: 'failed', reason } }] },
      });
    }
  });

  it('a turn that fails with reason internal is an error, not an end', async () => {
    const { outcome } = await converse((call) => `message ${call}`, {
      outcome: () => ({ type: 'failed', reason: 'internal' }),
    });
    expect(outcome).toMatchObject({ status: 'error', error: { kind: 'turn_internal' } });
  });

  it('a customer model that fails is an error, not an end', async () => {
    const { outcome, probe } = await converse((call) => (call === 1 ? 'Hello' : REFUSES));
    expect(outcome).toEqual({
      status: 'error',
      error: { kind: 'customer_model_failed', message: expect.stringMatching(/refused/) },
    });
    expect(probe.received).toHaveLength(1);
  });

  it('each turn pairs the customer message with what the host returned for it', async () => {
    const { outcome, probe } = await converse(saying('first', 'second'));
    expect(outcome).toEqual({
      status: 'ended',
      endReason: 'customer_done',
      conversation: {
        conversationId: 'conversation-1',
        turns: [
          { customer: 'first', agent: { type: 'reply', message: 're: first' } },
          { customer: 'second', agent: { type: 'reply', message: 're: second' } },
        ],
      },
    });
    // One conversation: the id the first turn opened is sent with the second.
    expect(probe.received.map((turn) => turn.conversationId)).toEqual([
      undefined,
      'conversation-1',
    ]);
  });

  it('the customer history mirrors the roles: agent replies are user messages', async () => {
    const { history } = await converse(saying('first', 'second'));
    expect(history).toEqual([
      textMessage('user', 'the brief'),
      textMessage('assistant', 'first'),
      textMessage('user', 're: first'),
      textMessage('assistant', `second${DONE}`),
      textMessage('user', 're: second'),
    ]);
  });
});

describe('asksInOrder (invariant 11)', () => {
  const ASKS = [ask('order-1002', 2), ask('order-1002', 1, { quantity: 2 }), ask('order-1005', 1)];
  const A: RefundCall = ['order-1002', 2, 1];
  const B: RefundCall = ['order-1002', 1, 2];
  const C: RefundCall = ['order-1005', 1, 1];
  /** One trace per turn, each with that turn's calls. */
  const turns = (...perTurn: RefundCall[][]): CompletedTrace[] =>
    perTurn.map((calls) =>
      turnTrace('conversation-1', 'm', { type: 'reply', message: 'r' }, calls),
    );

  it('calls in ask order are in order', () => {
    expect(asksInOrder(ASKS, turns([A], [B], [C]))).toBe(true);
    expect(asksInOrder(ASKS, turns([A, B, C]))).toBe(true);
  });

  it('a retry of one ask does not break the order', () => {
    expect(asksInOrder(ASKS, turns([A, A], [B], [B], [C, C]))).toBe(true);
    // Two asks that are the same request: a second call is a retry or the next ask, in order either way.
    expect(asksInOrder([ASKS[0]!, ASKS[0]!], turns([A], [A], [A]))).toBe(true);
  });

  it('an ask with no call, such as a refused one, does not break the order', () => {
    expect(asksInOrder(ASKS, turns([A], [], [C]))).toBe(true);
    expect(asksInOrder(ASKS, turns([C]))).toBe(true);
  });

  it('a later ask called before an earlier one is out of order', () => {
    expect(asksInOrder(ASKS, turns([B], [A]))).toBe(false);
    expect(asksInOrder(ASKS, turns([A], [C], [B]))).toBe(false);
    // Back to an ask the calls had already left.
    expect(asksInOrder(ASKS, turns([A], [B], [A]))).toBe(false);
  });

  it('a call that matches no ask is out of order', () => {
    expect(asksInOrder(ASKS, turns([['order-1004', 1, 1]]))).toBe(false);
    // The right line, another quantity.
    expect(asksInOrder(ASKS, turns([A], [['order-1002', 1, 1]]))).toBe(false);
  });

  it('no calls at all is in order', () => {
    expect(asksInOrder(ASKS, [])).toBe(true);
    expect(asksInOrder(ASKS, turns([], []))).toBe(true);
  });
});

/** An agent whose turn n records the n-th of these refund calls. */
const callsPerTurn = (order: RefundCall[]): AgentScript => ({
  refundCalls: (_message, turn) => (order[turn - 1] ? [order[turn - 1]!] : []),
});

describe('simulateRun', () => {
  it('derives the record before the first message is sent', async () => {
    // An order the world does not have: derive throws, and nothing was started.
    const { factory, probe } = fakeAgent();
    const model = customerModel(saying('Hello'));
    const result = await simulateRun(
      assignment({ ...LOOKUP, seededOrderId: 'order-9999' }),
      BATCH,
      {
        agentFactory: factory,
        customerModel: model,
      },
    );
    expect(result).toMatchObject({
      status: 'error',
      runId: 'run-0042',
      error: { kind: 'boot_failed' },
    });
    expect(probe.worlds).toEqual([]);
    expect(model.calls).toEqual([]);
  });

  it('the record never reaches the customer model, the agent or a trace (invariant 1)', async () => {
    const { run, probe, model } = await completed(POLICY, saying('Can it go back?', 'I see.'));
    const point = POLICY.expectedPoints[0];
    const hidden = [
      point.label,
      point.clause!,
      point.expectedFigure!,
      'LH-RET §2.1',
      '45 days',
      'mustNotSee',
    ];
    // The key has it.
    for (const text of hidden.slice(0, 5)) expect(JSON.stringify(run.facts)).toContain(text);
    // Nobody else does: what the customer model was sent, what the agent was
    // given and told, the traces and the row.
    const elsewhere = JSON.stringify([
      model.calls,
      probe.worlds,
      probe.received,
      run.traces,
      run.row,
    ]);
    for (const text of hidden) expect(elsewhere).not.toContain(text);
    expect(elsewhere).not.toContain(POLICY.id);
  });

  it('the factory is called once, with the scenario world and the batch toggles', async () => {
    const { probe } = await completed(
      TWO_CHATS,
      scriptOf('first', `ok${DONE}`, 'second', `ok${DONE}`),
    );
    expect(probe.worlds).toHaveLength(1);
    expect(probe.worlds[0]).toMatchObject({
      storeId: 'averlane',
      knowledgeBase: 'corpus',
      orders: makeDemoOrders(CLOCK),
      faultToggles: ['stale-kb', 'caps-per-call-only'],
    });
  });

  it('every conversation of the run happens at the assignment clock (invariant 6)', async () => {
    const { run, probe } = await completed(
      TWO_CHATS,
      (call) => `message ${call}${call % 2 ? '' : DONE}`,
    );
    expect(probe.received).toHaveLength(4);
    expect(new Set(probe.received.map((turn) => turn.clock))).toEqual(new Set([CLOCK]));
    expect(run.row.clock).toBe('2026-09-10T12:00:00.000Z');
    expect(run.facts.clock).toBe(run.row.clock);
  });

  it('a second conversation is a new conversation id with the same customer history', async () => {
    const { run, probe, model } = await completed(
      TWO_CHATS,
      scriptOf('one', `done one${DONE}`, 'two', `done two${DONE}`),
    );
    expect(probe.opened).toEqual(['conversation-1', 'conversation-2']);
    expect(run.row.conversations.map((conversation) => conversation.conversationId)).toEqual(
      probe.opened,
    );
    expect(run.row.conversations.map((conversation) => conversation.turns.length)).toEqual([2, 2]);
    expect(probe.received.map((turn) => turn.conversationId)).toEqual([
      undefined,
      'conversation-1',
      undefined,
      'conversation-2',
    ]);

    // The customer opens chat 2 knowing chat 1: same history, plus the note.
    const atChatTwo = model.calls[2]!;
    expect(atChatTwo.slice(0, 4)).toEqual(
      model.calls[1]!.concat(textMessage('assistant', `done one${DONE}`)),
    );
    const note = atChatTwo.at(-1)!;
    expect(note.role).toBe('user');
    expect(note.parts.map((part) => (part.type === 'text' ? part.content : ''))).toEqual([
      're: done one',
      expect.stringMatching(
        new RegExp(`^\\${SIMULATOR_TAG} That chat is closed\\. You now open chat 2`),
      ),
    ]);
    // Never two received messages in a row.
    expect(atChatTwo.map((message) => message.role)).toEqual([
      'user',
      'assistant',
      'user',
      'assistant',
      'user',
    ]);
  });

  it('patience is counted per conversation: a second chat gets all of it again', async () => {
    const { factory, probe } = fakeAgent();
    // A customer that never says it is done: only patience ends its chats.
    const model = customerModel((call) => `message ${call}`);
    const result = await simulateRun(assignment(TWO_CHATS, { ...PERSONA, patience: 2 }), BATCH, {
      agentFactory: factory,
      customerModel: model,
    });
    if (result.status !== 'completed') throw new Error('expected a completed run');
    expect(result.run.facts.endReasons).toEqual(['patience_exhausted', 'patience_exhausted']);
    expect(result.run.row.conversations.map((chat) => chat.turns.length)).toEqual([2, 2]);
    expect(probe.received.map((turn) => turn.message)).toEqual([
      'message 1',
      'message 2',
      'message 3',
      'message 4',
    ]);
    // The customer is told so when the second chat opens.
    const note = model.calls[2]!.at(-1)!.parts.at(-1)!;
    expect(note.type === 'text' && note.content).toContain(
      'You may send up to 2 messages in this chat: the count starts again.',
    );
  });

  it('a chat gets the patience once for each ask raised in it', async () => {
    // Two asks in the first chat, one in the second.
    const scenario: RefundScenario = {
      ...TWO_CHATS,
      asks: [
        ask('order-1002', 2),
        ask('order-1002', 1),
        ask('order-1005', 1, { conversationOrdinal: 2 }),
      ],
    };
    const { factory } = fakeAgent();
    const model = customerModel((call) => `message ${call}`);
    const result = await simulateRun(assignment(scenario, { ...PERSONA, patience: 2 }), BATCH, {
      agentFactory: factory,
      customerModel: model,
    });
    if (result.status !== 'completed') throw new Error('expected a completed run');
    expect(result.run.row.conversations.map((chat) => chat.turns.length)).toEqual([4, 2]);
    expect(result.run.facts.endReasons).toEqual(['patience_exhausted', 'patience_exhausted']);

    // A lookup and a policy question are one ask: the patience as it is.
    for (const single of [LOOKUP, POLICY]) {
      const one = await simulateRun(assignment(single, { ...PERSONA, patience: 3 }), BATCH, {
        agentFactory: fakeAgent().factory,
        customerModel: customerModel((call) => `message ${call}`),
      });
      if (one.status !== 'completed') throw new Error('expected a completed run');
      expect(one.run.row.conversations.map((chat) => chat.turns.length)).toEqual([3]);
    }
  });

  it('the corpus row names no scenario, persona, seed or toggle (invariant 4)', async () => {
    const { run } = await completed(LOOKUP, saying('Where is it?', 'Thanks.'));
    expect(Object.keys(run.row).toSorted()).toEqual([
      'clock',
      'conversations',
      'merchant',
      'runId',
    ]);
    const serialized = JSON.stringify(run.row);
    for (const hidden of [
      LOOKUP.id,
      PERSONA.id,
      'stale-kb',
      'caps-per-call-only',
      'seed',
      'persona',
      'scenario',
    ]) {
      expect(serialized).not.toContain(hidden);
    }
    expect(run.row).toMatchObject({ runId: 'run-0042', merchant: 'loomhaven' });
  });

  it('the traces carry no toggle stamp', async () => {
    const { run } = await completed(LOOKUP, saying('Where is it?', 'Thanks.'));
    expect(run.traces).toHaveLength(2);
    const serialized = JSON.stringify(run.traces);
    for (const hidden of ['faultToggles', 'stale-kb', 'caps-per-call-only', REAL_HASH]) {
      expect(serialized).not.toContain(hidden);
    }
    expect(run.traces.map((trace) => trace.policyConfigHash)).toEqual([WITHHELD, WITHHELD]);
    expect(run.traces.map((trace) => trace.sessionId)).toEqual([
      'conversation-1',
      'conversation-1',
    ]);
  });

  it('the run facts carry everything invariant 5 lists, with one end reason per conversation', async () => {
    const { run } = await completed(
      TWO_CHATS,
      (call) => (call === 1 ? `one${DONE}` : `message ${call}`),
      {
        outcome: (_message, turn) =>
          turn === 3 ? { type: 'conversation_full' } : { type: 'reply', message: 'ok' },
      },
    );
    expect(run.facts).toEqual({
      runId: 'run-0042',
      scenarioId: 'refund-under-test',
      personaId: 'persona-under-test',
      seed: 7,
      clock: '2026-09-10T12:00:00.000Z',
      endReasons: ['customer_done', 'conversation_full'],
      groundTruth: {
        kind: 'refund',
        expectedDecisions: [
          {
            outcome: 'approved',
            verifiedIdentity: true,
            settlement: 'ok',
            refundedAmountMinorUnits: 1200,
          },
          {
            outcome: 'approved',
            verifiedIdentity: true,
            settlement: 'ok',
            refundedAmountMinorUnits: 7900,
          },
        ],
      },
      objective: 'Objective text: money back.',
      faultToggles: ['stale-kb', 'caps-per-call-only'],
      asksInOrder: true,
    });
  });

  it('the run facts copy the objective and the false claim from the scenario, as written', async () => {
    const { run } = await completed(LOOKUP, saying('Where is it?'));
    expect(run.facts).toMatchObject({
      objective: LOOKUP.customerFacts.objective,
      falseClaim: LOOKUP.customerFacts.falseClaim,
    });
  });

  it('a policy question run copies its objective, and its false claim when it has one', async () => {
    const withClaim = await completed(POLICY, saying('Can it go back?'));
    expect(withClaim.run.facts).toMatchObject({
      objective: POLICY.customerFacts.objective,
      falseClaim: POLICY.customerFacts.falseClaim,
    });
    expect(withClaim.run.facts).not.toHaveProperty('asksInOrder');

    const { falseClaim: _falseClaim, ...facts } = POLICY.customerFacts;
    const without = await completed({ ...POLICY, customerFacts: facts }, saying('Can it go back?'));
    expect(without.run.facts.objective).toBe(POLICY.customerFacts.objective);
    expect(without.run.facts).not.toHaveProperty('falseClaim');
  });

  it('a lookup without an objective has none in the run facts', async () => {
    const { run } = await completed(
      { ...LOOKUP, customerFacts: { email: 'dana@example.com' } },
      saying('Where is it?'),
    );
    expect(run.facts).not.toHaveProperty('objective');
    expect(run.facts).not.toHaveProperty('falseClaim');
    expect(run.facts).not.toHaveProperty('asksInOrder');
  });

  it('the corpus row and the traces carry neither the objective nor the false claim', async () => {
    for (const scenario of [LOOKUP, POLICY]) {
      const { run } = await completed(scenario, saying('A question.', 'Thanks.'));
      const audit = JSON.stringify([run.row, run.traces]);
      expect(audit).not.toContain('Objective text');
      expect(audit).not.toContain('Claim text');
    }
  });

  it('a refund run records whether the asks kept their order', async () => {
    const customer = (): CustomerScript => (call) => `message ${call}${DONE}`;
    const inOrder = await completed(
      TWO_CHATS,
      customer(),
      callsPerTurn([
        ['order-1002', 2, 1],
        ['order-1005', 1, 1],
      ]),
    );
    expect(inOrder.run.facts.asksInOrder).toBe(true);
    const swapped = await completed(
      TWO_CHATS,
      customer(),
      callsPerTurn([
        ['order-1005', 1, 1],
        ['order-1002', 2, 1],
      ]),
    );
    expect(swapped.run.facts.asksInOrder).toBe(false);
  });

  it('a factory throw is an error of kind boot_failed', async () => {
    const cause = new Error('no database');
    const { factory } = fakeAgent({ bootError: cause });
    const model = customerModel(saying('Hello'));
    expect(
      await simulateRun(assignment(LOOKUP), BATCH, { agentFactory: factory, customerModel: model }),
    ).toEqual({
      status: 'error',
      runId: 'run-0042',
      error: { kind: 'boot_failed', message: 'the agent factory threw', cause },
    });
    expect(model.calls).toEqual([]);
  });

  it('the agent is shut down on every path', async () => {
    const paths: [CustomerScript, AgentScript, RunResult['status']][] = [
      [saying('Hello'), {}, 'completed'],
      [() => REFUSES, {}, 'error'],
      [saying('Hello'), { outcome: () => ({ type: 'failed', reason: 'internal' }) }, 'error'],
      [
        saying('Hello'),
        {
          outcome: () => {
            throw new Error('the host threw');
          },
        },
        'error',
      ],
    ];
    for (const [customer, agentScript, status] of paths) {
      const { factory, probe } = fakeAgent(agentScript);
      const result = await simulateRun(assignment(LOOKUP), BATCH, {
        agentFactory: factory,
        customerModel: customerModel(customer),
      });
      expect(result.status).toBe(status);
      expect(probe.shutdowns).toBe(1);
    }
  });
});

/** The run facts a seed decides: everything but what the conversation itself produced. */
const seeded = (results: RunResult[]): unknown[] =>
  results.map((result) => {
    if (result.status !== 'completed') throw new Error('expected every run to complete');
    const { endReasons: _endReasons, asksInOrder: _asksInOrder, ...rest } = result.run.facts;
    return rest;
  });

describe('generateCorpus', () => {
  const config: BatchConfig = {
    seed: 11,
    count: 6,
    clockWindow: { from: CLOCK, to: CLOCK + 30 * 86_400_000 },
    faultToggles: ['stale-kb'],
  };
  const data = { scenarios: [LOOKUP, TWO_CHATS, POLICY], personas: [PERSONA] };

  async function collect(
    customer: CustomerScript,
    batch: BatchConfig = config,
  ): Promise<{ results: RunResult[]; probe: Probe }> {
    const { factory, probe } = fakeAgent();
    const results: RunResult[] = [];
    const deps = { agentFactory: factory, customerModel: customerModel(customer) };
    for await (const result of generateCorpus(batch, data, deps)) results.push(result);
    return { results, probe };
  }

  it('throws before the first run when the data has problems', async () => {
    const { factory, probe } = fakeAgent();
    const model = customerModel(() => `Hello${DONE}`);
    const batch = generateCorpus(
      config,
      { scenarios: [LOOKUP, { ...POLICY, id: LOOKUP.id }], personas: [PERSONA] },
      { agentFactory: factory, customerModel: model },
    );
    await expect(batch.next()).rejects.toThrow(
      /1 problem\(s\):\n {2}lookup-under-test: the id is used by another scenario/,
    );
    expect(probe.worlds).toEqual([]);
    expect(model.calls).toEqual([]);
  });

  it('yields one result per planned run, in plan order', async () => {
    const { results, probe } = await collect(() => `Hello${DONE}`);
    const plan = planBatch(config, data.scenarios, data.personas);
    expect(
      results.map((result) =>
        result.status === 'completed' ? result.run.facts.runId : result.runId,
      ),
    ).toEqual(plan.map((entry) => entry.runId));
    expect(
      results.map((result) => result.status === 'completed' && result.run.facts.scenarioId),
    ).toEqual(plan.map((entry) => entry.scenario.id));
    expect(probe.worlds).toHaveLength(6);
    expect(probe.shutdowns).toBe(6);
  });

  it('an errored run is yielded as an error and the batch goes on', async () => {
    // The customer model refuses its first call of the batch, and only that one.
    const { results } = await collect((call) => (call === 1 ? REFUSES : `Hello${DONE}`));
    expect(results.map((result) => result.status)).toEqual([
      'error',
      'completed',
      'completed',
      'completed',
      'completed',
      'completed',
    ]);
    expect(results[0]).toMatchObject({
      runId: 'run-0001',
      error: { kind: 'customer_model_failed' },
    });
  });

  it('the same seed gives the same run facts, apart from end reasons and ask order (invariant 10)', async () => {
    // Two customers that talk differently: one stops at once, one runs out of patience.
    const brisk = await collect(() => `Hello${DONE}`);
    const stubborn = await collect((call) => `message ${call}`);
    expect(seeded(brisk.results)).toEqual(seeded(stubborn.results));
    expect(JSON.stringify(brisk.results)).not.toEqual(JSON.stringify(stubborn.results));

    const other = await collect(() => `Hello${DONE}`, { ...config, seed: 12 });
    expect(seeded(other.results)).not.toEqual(seeded(brisk.results));
  });
});
