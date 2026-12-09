// Plumbing: the corpus as a person reads it. A corpus row has what was
// said; the traces have what the agent did to say it, buried under every
// model call's full input. This shapes one run into what a reader page
// shows: each turn with the steps behind it, and nothing else.
//
// Built from the audit side only, a row and its audit traces, so a reader
// made from it can hold nothing the key holds (invariants 1 and 4).

import type { AuditTrace, CorpusRow, Merchant, TranscriptTurn } from './types.js';

/** One cap of a policy decision: the limit, what was already used, what was asked. Minor units. */
export type ReaderCap = {
  kind: string;
  currency: string;
  cap: number;
  consumed: number;
  requested: number;
  outcome: string;
};

/** One ranked chunk of a policy search, cut ones included. */
export type ReaderChunk = {
  /** The citation as the agent is given it: document and section, or the document alone. */
  cite: string;
  title: string;
  tier: string;
  distance: number;
  /** Ranked, then cut by the threshold: the agent never saw it. */
  dropped: boolean;
  text: string;
};

/** One thing the agent did inside a turn, in the order it happened. */
export type ReaderStep =
  | { kind: 'tool'; name: string; args: unknown; state: string; result?: unknown }
  | {
      kind: 'policy';
      outcome: string;
      reason?: string;
      /** Each eligibility rule, and why it failed when it did. */
      eligibility: readonly { rule: string; passed: boolean; reason?: string }[];
      caps: readonly ReaderCap[];
    }
  | { kind: 'retrieval'; query: string; verdict: string; chunks: readonly ReaderChunk[] };

export type ReaderTurn = TranscriptTurn & {
  /** Null when the traces hold no trace for the turn. */
  steps: readonly ReaderStep[] | null;
};

export type ReaderRun = {
  runId: string;
  merchant: Merchant;
  clock: string;
  conversations: readonly { conversationId: string; turns: readonly ReaderTurn[] }[];
};

/** The steps of one turn. Model calls and the turn span are left out: the row already has what was said. */
function stepsOf(trace: AuditTrace): ReaderStep[] {
  const steps = trace.spans
    .toSorted((a, b) => a.startedAt - b.startedAt)
    .flatMap((span): ReaderStep[] => {
      switch (span.kind) {
        case 'tool_execution':
          return [
            {
              kind: 'tool',
              name: span.toolName,
              args: span.args,
              state: span.resultState ?? span.status,
              ...(span.result === undefined ? {} : { result: span.result }),
            },
          ];
        case 'policy_decision':
          return [
            {
              kind: 'policy',
              outcome: span.outcome ?? span.status,
              ...(span.reason === undefined ? {} : { reason: span.reason }),
              eligibility: (span.decision?.eligibility ?? []).map((verdict) =>
                verdict.passed
                  ? { rule: verdict.ruleKind, passed: true }
                  : { rule: verdict.ruleKind, passed: false, reason: verdict.reason },
              ),
              caps: (span.decision?.perCap ?? []).map((cap) => ({
                kind: cap.kind,
                currency: cap.currency,
                cap: cap.capAmountMinorUnits,
                consumed: cap.consumedAmountMinorUnits,
                requested: cap.requestedAmountMinorUnits,
                outcome: cap.outcome,
              })),
            },
          ];
        case 'retrieval':
          return [
            {
              kind: 'retrieval',
              query: span.query,
              verdict: span.verdict ?? span.status,
              chunks: (span.chunks ?? []).map((chunk) => ({
                cite:
                  chunk.sectionRef === chunk.docId
                    ? chunk.docId
                    : `${chunk.docId} ${chunk.sectionRef}`,
                title: chunk.docTitle,
                tier: chunk.tier,
                distance: chunk.distance,
                dropped: chunk.dropped,
                text: chunk.text,
              })),
            },
          ];
        case 'model_call':
        case 'turn':
          return [];
        default:
          span satisfies never;
          return [];
      }
    });
  // A policy search returns its ranked chunks as the tool result too. The
  // search step right after it shows them, so the copy is dropped: on a
  // large corpus it would be half the page.
  return steps.map((step, index) => {
    if (step.kind !== 'tool' || steps[index + 1]?.kind !== 'retrieval') return step;
    const { result: _result, ...call } = step;
    return call;
  });
}

/**
 * One run for the reader: the row's turns, each with the steps of its
 * trace. A trace belongs to a conversation by its session id, and to a
 * turn by its position among that conversation's traces: the host exports
 * one trace per turn, in turn order.
 */
export function toReaderRun(row: CorpusRow, traces: readonly AuditTrace[]): ReaderRun {
  const bySession = new Map<string, AuditTrace[]>();
  for (const trace of traces) {
    const held = bySession.get(trace.sessionId);
    if (held) held.push(trace);
    else bySession.set(trace.sessionId, [trace]);
  }
  return {
    runId: row.runId,
    merchant: row.merchant,
    clock: row.clock,
    conversations: row.conversations.map((conversation) => ({
      conversationId: conversation.conversationId,
      turns: conversation.turns.map((turn, index) => {
        const trace = bySession.get(conversation.conversationId)?.[index];
        return { ...turn, steps: trace ? stepsOf(trace) : null };
      }),
    })),
  };
}
