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
//      at the same clock, with the same customer;
//   5. read the traces off the handle and remove the toggle stamp;
//   6. assemble the corpus row and the run facts, and shut the agent down.
// The record from step 2 is next used in step 6. Nothing between them is
// given it.

import type { CompletedTrace, Message, ModelClient } from '@kept-hq/core';
import type { EvalAgent } from '@kept-hq/evals';
import { plumbingPending } from './pending.js';
import type {
  Assignment,
  BatchConfig,
  CorpusConversation,
  EndReason,
  Persona,
  RefundAsk,
  RunResult,
  Scenario,
  SimulationErrorKind,
  SimulatorDeps,
} from './types.js';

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
 *   answer to it is the last turn (`customer_done`);
 * - the customer has sent `patience` messages and the agent has answered
 *   the last one (`patience_exhausted`);
 * - the agent's turn is terminal: `conversation_full`, or `failed` for any
 *   reason but `internal` (`conversation_full`, `turn_failed`).
 * A turn that fails with reason `internal`, and a customer model that
 * fails, void the run instead: those are infrastructure.
 */
export async function runConversation(
  agent: Pick<EvalAgent, 'handleNewMessage'>,
  customer: CustomerSession,
  patience: number,
): Promise<ConversationOutcome> {
  return plumbingPending(
    `runConversation(${typeof agent.handleNewMessage}, ${customer.history.length} message(s), patience ${patience})`,
  );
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
  return plumbingPending(`asksInOrder(${asks.length} ask(s), ${traces.length} trace(s))`);
}

/** One run of one assignment, steps 1 to 6 above. Always shuts the agent down; never throws for what a model did. */
export async function simulateRun(
  assignment: Assignment,
  config: Pick<BatchConfig, 'seed' | 'faultToggles'>,
  deps: SimulatorDeps,
): Promise<RunResult> {
  return plumbingPending(
    `simulateRun(${assignment.runId}, seed ${config.seed}, ${typeof deps.agentFactory})`,
  );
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
  yield plumbingPending(
    `generateCorpus(seed ${config.seed}, ${data.scenarios.length} scenario(s), ${data.personas.length} persona(s), ${typeof deps.agentFactory})`,
  );
}
