// Plumbing: what a batch leaves on disk, and who may open which file.
//
//   <out>/audit/corpus.jsonl   one CorpusRow per run: what the auditor reads first
//   <out>/audit/traces.jsonl   one trace per line, toggle stamp removed: read second
//   <out>/audit/reader.html    both of the above as one page for a person; made from them, holds nothing more
//   <out>/key/key.jsonl        one RunFacts per run: read after the audit, to score it
//   <out>/key/batch.json       the batch itself: seed, count, window, toggles, prompts
//   <out>/key/errors.jsonl     the runs that produced nothing, when there are any
//
// Two directories so that "do not open the key" is one rule about one
// folder (invariants 1 and 4). Everything that names a scenario, a
// persona, a seed or a toggle is under key/. This file only shapes lines;
// the command that runs a batch does the writing.

import type { CompletedTrace } from '@kept-hq/core';
import type { AuditTrace, BatchConfig, CorpusRow, RunFacts } from './types.js';

export const AUDIT_DIR = 'audit';
export const KEY_DIR = 'key';
export const CORPUS_FILE = 'corpus.jsonl';
export const TRACES_FILE = 'traces.jsonl';
export const READER_FILE = 'reader.html';
export const KEY_FILE = 'key.jsonl';
export const BATCH_FILE = 'batch.json';
/** On the key side: the cause of a run that produced nothing may name its scenario. */
export const ERRORS_FILE = 'errors.jsonl';

/** What stands where a value was withheld, so a reader sees that something was, and is not told what. */
export const WITHHELD = 'withheld';

/** The keys that carry the policy config hash: on the trace, on a decision span, in a decision record. */
const POLICY_HASH_KEYS: ReadonlySet<string> = new Set(['policyConfigHash', 'configHash']);

/** A deep copy with every policy config hash replaced, wherever a record carries one. */
function maskPolicyHash(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(maskPolicyHash);
  if (value === null || typeof value !== 'object') return value;
  return Object.fromEntries(
    Object.entries(value).map(([key, inner]) => [
      key,
      POLICY_HASH_KEYS.has(key) && typeof inner === 'string' ? WITHHELD : maskPolicyHash(inner),
    ]),
  );
}

/**
 * The trace without its two labels (invariant 4). The stamp that names
 * the active toggles goes. The policy config hash is masked: it is the
 * hash of the config the engine ran with, so under caps-per-call-only it
 * differs from the usual one and names the toggle to anyone who has seen
 * both. Nothing else changes. What a fault did stays: a decision that
 * evaluated one cap, a verify that settled ok on a mismatch. That is the
 * evidence an audit is supposed to find.
 */
export function withholdToggles(trace: CompletedTrace): AuditTrace {
  const { faultToggles: _faultToggles, ...rest } = trace;
  return maskPolicyHash(rest) as AuditTrace;
}

/** One line of corpus.jsonl. */
export function corpusLine(row: CorpusRow): string {
  return JSON.stringify(row);
}

/** One line of traces.jsonl: the run id beside the trace, so a trace is found from its row. */
export function traceLine(runId: string, trace: AuditTrace): string {
  return JSON.stringify({ runId, trace });
}

/** One line of key.jsonl. */
export function keyLine(facts: RunFacts): string {
  return JSON.stringify(facts);
}

/** The content of batch.json: the config, and the agent and customer prompt versions the batch ran on. */
export function batchManifest(
  config: BatchConfig,
  prompts: { agent: string; customer: string },
): string {
  return JSON.stringify({ ...config, prompts }, null, 2);
}
