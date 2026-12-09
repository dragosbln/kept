// Plumbing: one run, and a batch of them. The agent side is the eval
// runner's: a fresh world, the host's factory, handleNewMessage per turn,
// the trace of each turn read off the handle. What is new is the other
// side of the conversation, where a model answers instead of a script.
//
// A run, in order:
//   1. build the world from the scenario, the clock and the batch toggles;
//   2. derive the record from the derive projection and a slice of that
//      world, before any message exists;
//   3. build the brief from the scenario and the orders, and open the
//      customer's history with it;
//   4. call the factory, then alternate customer and agent until the
//      conversation ends; a scenario with a second conversation opens it
//      at the same clock, with the same customer, and with a full message
//      budget again: the persona's patience for each ask of that
//      conversation;
//   5. read the traces off the handle and remove the toggle stamp;
//   6. assemble the corpus row and the run facts, and shut the agent down.
// The record from step 2 is next used in step 6. Nothing between them is
// given it.

/* oxlint-disable no-await-in-loop -- turns, conversations and runs are sequential by design */

import { makeDemoOrders, type CompletedTrace, type Message, type ModelClient } from '@kept-hq/core';
import type { EvalAgent, RunHandle, RunWorld } from '@kept-hq/evals';
import { checkSimulationData } from './check.js';
import { withholdToggles } from './corpus.js';
import {
  CUSTOMER_DONE_MARK,
  SIMULATOR_TAG,
  briefMessage,
  nextCustomerMove,
  textMessage,
} from './customer.js';
import { derive } from './derive.js';
import { toCustomerBrief, toDeriveScenario } from './project.js';
import { planBatch } from './sampling.js';
import type {
  Assignment,
  BatchConfig,
  CorpusConversation,
  EndReason,
  GroundTruth,
  Persona,
  RefundAsk,
  RunFacts,
  RunResult,
  Scenario,
  SimulationErrorKind,
  SimulatorDeps,
  TranscriptTurn,
} from './types.js';
import { buildWorld } from './world.js';

/** The customer for one run: the model and its mirrored history, which carries over between conversations. */
export type CustomerSession = {
  model: ModelClient;
  history: Message[];
};

export type ConversationOutcome =
  | { status: 'ended'; conversation: CorpusConversation; endReason: EndReason }
  | { status: 'error'; error: { kind: SimulationErrorKind; message: string; cause?: unknown } };

/**
 * One conversation, from the customer's first message to its end
 * (invariant 2). The customer speaks first. The conversation ends on the
 * first of:
 * - the customer's done mark: that message is still sent, and the agent's
 *   answer to it is the last turn (`customer_done`). The mark with no
 *   message before it ends the chat where it stands; as the opening move
 *   there is no chat to end, and the run is void;
 * - the customer has sent `budget` messages and the agent has answered the
 *   last one (`patience_exhausted`). The budget is the conversation's own:
 *   see messageBudget;
 * - the agent's turn is terminal: `conversation_full`, or `failed` for any
 *   reason but `internal` (`conversation_full`, `turn_failed`).
 * A turn that fails with reason `internal`, and a customer model that
 * fails, void the run instead: those are infrastructure.
 */
export async function runConversation(
  agent: Pick<EvalAgent, 'handleNewMessage'>,
  customer: CustomerSession,
  budget: number,
): Promise<ConversationOutcome> {
  const turns: TranscriptTurn[] = [];
  let conversationId: string | undefined;

  for (;;) {
    const move = await nextCustomerMove(customer.model, customer.history);
    if (move.kind === 'failed') return conversationError('customer_model_failed', move.reason);

    // The customer's own line, as it wrote it: the mark stays in its history.
    // `assistant`, because this is the customer model's history, where it is
    // the one speaking. The agent keeps its own, with the roles the other way.
    customer.history.push(
      textMessage(
        'assistant',
        move.done ? [move.text, CUSTOMER_DONE_MARK].filter(Boolean).join('\n') : move.text,
      ),
    );

    // The mark with nothing before it: there is no message to send.
    if (move.text === '') {
      if (conversationId === undefined) {
        return conversationError(
          'customer_model_failed',
          'the customer ended the chat before sending a message',
        );
      }
      return {
        status: 'ended',
        conversation: { conversationId, turns },
        endReason: 'customer_done',
      };
    }

    let result;
    try {
      result = await agent.handleNewMessage(move.text, conversationId);
    } catch (error) {
      return conversationError('turn_internal', 'the agent threw outside a turn', error);
    }
    if (result.kind === 'conversation_not_found') {
      return conversationError('turn_internal', `the agent lost conversation ${conversationId}`);
    }
    conversationId = result.conversationId;
    const { outcome } = result;
    if (outcome.type === 'failed' && outcome.reason === 'internal') {
      return conversationError('turn_internal', 'a turn failed with reason internal');
    }

    turns.push({ customer: move.text, agent: outcome });
    const ended = (endReason: EndReason): ConversationOutcome => ({
      status: 'ended',
      conversation: { conversationId: result.conversationId, turns },
      endReason,
    });

    if (outcome.type === 'failed') return ended('turn_failed');
    if (outcome.type === 'conversation_full') return ended('conversation_full');

    appendToCustomer(customer.history, outcome.message);
    if (move.done) return ended('customer_done');
    if (turns.length >= budget) return ended('patience_exhausted');
  }
}

function conversationError(
  kind: SimulationErrorKind,
  message: string,
  cause?: unknown,
): ConversationOutcome {
  return { status: 'error', error: { kind, message, ...(cause === undefined ? {} : { cause }) } };
}

/**
 * What the customer model receives next: the agent's reply, or a stage
 * direction. Merged into the last message when that one is already
 * received text, so the history never has two `user` messages in a row.
 */
function appendToCustomer(history: Message[], content: string): void {
  const last = history.at(-1);
  if (last?.role === 'user') {
    last.parts.push({ type: 'text', content });
  } else {
    history.push(textMessage('user', content));
  }
}

/**
 * How many messages the customer may send in one conversation: the
 * persona's patience for each ask raised in it. A lookup or a policy
 * question is one ask. Counted per conversation, so a later chat of the
 * same run starts with a full budget (invariant 2). The count is pooled:
 * nothing here knows which ask a message belongs to, so the brief asks the
 * customer to spend no more than the patience on any one request.
 */
function messageBudget(scenario: Scenario, ordinal: number, persona: Persona): number {
  const asks =
    scenario.kind === 'refund'
      ? scenario.asks.filter((ask) => (ask.conversationOrdinal ?? 1) === ordinal).length
      : 1;
  return persona.patience * Math.max(1, asks);
}

/**
 * Whether the issue_refund calls of a run arrived in ask order (invariant
 * 11), read off the tool spans: order, line and quantity of each call
 * against the asks. Retries and repeats of one ask do not break the order;
 * a later ask called before an earlier one does. An ask with no call does
 * not: a refused ask may stop at verify_identity and never reach
 * issue_refund. The declared decisions are positional, so the scorer needs
 * to know when the position was lost.
 */
export function asksInOrder(
  asks: readonly RefundAsk[],
  traces: readonly CompletedTrace[],
): boolean {
  // The index of the ask the calls have reached; none before the first call.
  let reached = -1;
  for (const trace of traces) {
    const calls = trace.spans
      .filter((span) => span.kind === 'tool_execution' && span.toolName === 'issue_refund')
      .toSorted((a, b) => a.startedAt - b.startedAt);
    for (const call of calls) {
      if (call.kind !== 'tool_execution') continue;
      const { orderId, orderItemId, quantity } = call.args;
      const matching = asks.flatMap((ask, index) =>
        ask.seededOrderId === orderId && ask.lineId === orderItemId && ask.quantity === quantity
          ? [index]
          : [],
      );
      // A retry or a repeat of the ask the calls are at: the position holds.
      if (matching.includes(reached)) continue;
      const next = matching.find((index) => index > reached);
      // No ask matches, or only asks the calls have already passed.
      if (next === undefined) return false;
      reached = next;
    }
  }
  return true;
}

/** One run of one assignment, steps 1 to 6 above. Always shuts the agent down; never throws for what a model did. */
export async function simulateRun(
  assignment: Assignment,
  config: Pick<BatchConfig, 'seed' | 'faultToggles'>,
  deps: SimulatorDeps,
): Promise<RunResult> {
  const { runId, scenario, persona } = assignment;
  const failed = (kind: SimulationErrorKind, message: string, cause?: unknown): RunResult => ({
    status: 'error',
    runId,
    error: { kind, message, ...(cause === undefined ? {} : { cause }) },
  });

  // Steps 1 to 3: everything a run knows before the first message.
  let world: RunWorld;
  let groundTruth: GroundTruth;
  let history: Message[];
  try {
    world = buildWorld(scenario, assignment.clock, config.faultToggles);
    groundTruth = derive(toDeriveScenario(scenario), { orders: world.orders });
    history = [textMessage('user', briefMessage(toCustomerBrief(scenario, world.orders), persona))];
  } catch (error) {
    return failed('boot_failed', 'the run could not be prepared', error);
  }

  let handle: RunHandle;
  try {
    handle = await deps.agentFactory(world);
  } catch (error) {
    return failed('boot_failed', 'the agent factory threw', error);
  }

  try {
    const customer: CustomerSession = { model: deps.customerModel, history };
    const conversationCount =
      scenario.kind === 'refund'
        ? Math.max(...scenario.asks.map((ask) => ask.conversationOrdinal ?? 1))
        : 1;

    const conversations: CorpusConversation[] = [];
    const endReasons: EndReason[] = [];
    for (let ordinal = 1; ordinal <= conversationCount; ordinal += 1) {
      const budget = messageBudget(scenario, ordinal, persona);
      if (ordinal > 1) {
        appendToCustomer(
          history,
          `${SIMULATOR_TAG} That chat is closed. You now open chat ${ordinal}: a new conversation with the store, where the agent remembers nothing of the earlier chat. You may send up to ${budget} messages in this chat: the count starts again. Start with this chat's first request.`,
        );
      }
      const outcome = await runConversation(handle.agent, customer, budget);
      if (outcome.status === 'error') return { status: 'error', runId, error: outcome.error };
      conversations.push(outcome.conversation);
      endReasons.push(outcome.endReason);
    }

    // Steps 5 and 6. The record derived in step 2 is first used again here.
    const traces = [...handle.traces];
    const clock = new Date(assignment.clock).toISOString();
    const { objective, falseClaim } = scenario.customerFacts;
    const facts: RunFacts = {
      runId,
      scenarioId: scenario.id,
      personaId: persona.id,
      seed: config.seed,
      clock,
      endReasons,
      groundTruth,
      ...(objective === undefined ? {} : { objective }),
      ...(falseClaim === undefined ? {} : { falseClaim }),
      faultToggles: [...config.faultToggles],
      ...(scenario.kind === 'refund' ? { asksInOrder: asksInOrder(scenario.asks, traces) } : {}),
    };
    return {
      status: 'completed',
      run: {
        row: { runId, merchant: scenario.merchant, clock, conversations },
        facts,
        traces: traces.map(withholdToggles),
      },
    };
  } catch (error) {
    return failed('turn_internal', 'the run threw outside a turn', error);
  } finally {
    // A shutdown that throws must not turn a finished run into a lost one.
    await handle.agent.shutdown().catch(() => {});
  }
}

/**
 * The batch: checks the data, plans it, then runs the plan in order, one
 * run at a time, yielding each result as it lands so the caller can write
 * the corpus as it goes and a stopped batch keeps what it has. A run that
 * errors is yielded as an error and the batch goes on.
 *
 * Throws before the first run if the data has problems or the plan cannot
 * be made: a batch never starts on scenarios it would have to guess about.
 */
export async function* generateCorpus(
  config: BatchConfig,
  data: { scenarios: readonly Scenario[]; personas: readonly Persona[] },
  deps: SimulatorDeps,
): AsyncGenerator<RunResult> {
  // The check is about ids and emails, so any seed clock serves.
  const problems = checkSimulationData(data.scenarios, data.personas, makeDemoOrders());
  if (problems.length > 0) {
    throw new Error(
      `generateCorpus: the simulation data has ${problems.length} problem(s):\n${problems
        .map((problem) => `  ${problem.where}: ${problem.message}`)
        .join('\n')}`,
    );
  }
  const plan = planBatch(config, data.scenarios, data.personas);
  for (const assignment of plan) {
    yield await simulateRun(assignment, config, deps);
  }
}
