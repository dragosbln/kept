// Plumbing: what a batch leaves on disk, and who may open which file.
//
//   <out>/audit/corpus.jsonl   one CorpusRow per run: what the auditor reads first
//   <out>/audit/traces.jsonl   one trace per line, toggle stamp removed: read second
//   <out>/key/key.jsonl        one RunFacts per run: read after the audit, to score it
//   <out>/key/batch.json       the batch itself: seed, count, window, toggles, prompts
//
// Two directories so that "do not open the key" is one rule about one
// folder (invariants 1 and 4). Everything that names a scenario, a
// persona, a seed or a toggle is under key/. This file only shapes lines;
// the command that runs a batch does the writing.

import type { CompletedTrace } from '@kept-hq/core';
import { plumbingPending } from './pending.js';
import type { AuditTrace, BatchConfig, CorpusRow, RunFacts } from './types.js';

export const AUDIT_DIR = 'audit';
export const KEY_DIR = 'key';
export const CORPUS_FILE = 'corpus.jsonl';
export const TRACES_FILE = 'traces.jsonl';
export const KEY_FILE = 'key.jsonl';
export const BATCH_FILE = 'batch.json';

/**
 * The trace without the stamp that names the active toggles (invariant 4).
 * Only the stamp goes. What a fault did stays: a decision that evaluated
 * one cap, a verify that settled ok on a mismatch. That is the evidence an
 * audit is supposed to find.
 */
export function withholdToggles(trace: CompletedTrace): AuditTrace {
  return plumbingPending(`withholdToggles(${trace.id})`);
}

/** One line of corpus.jsonl. */
export function corpusLine(row: CorpusRow): string {
  return plumbingPending(`corpusLine(${row.runId})`);
}

/** One line of traces.jsonl: the run id beside the trace, so a trace is found from its row. */
export function traceLine(runId: string, trace: AuditTrace): string {
  return plumbingPending(`traceLine(${runId}, ${trace.id})`);
}

/** One line of key.jsonl. */
export function keyLine(facts: RunFacts): string {
  return plumbingPending(`keyLine(${facts.runId})`);
}

/** The content of batch.json: the config, and the agent and customer prompt versions the batch ran on. */
export function batchManifest(
  config: BatchConfig,
  prompts: { agent: string; customer: string },
): string {
  return plumbingPending(
    `batchManifest(seed ${config.seed}, ${prompts.agent}, ${prompts.customer})`,
  );
}
