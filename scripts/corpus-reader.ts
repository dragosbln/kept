// Writes the reader page of a corpus: audit/reader.html, one self-contained
// file with every run of the corpus in it. A person reads a corpus there,
// not in the JSONL files the batch wrote.
//
// It reads the audit side only, corpus.jsonl and traces.jsonl, and never
// opens key/: the page holds nothing an auditor may not see before the
// audit is scored, which is the point of keeping the key in a folder of
// its own. The traces are behind a switch on the
// page, off by default, so the transcript is still what is read first.

import { createHash } from 'node:crypto';
import { readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import {
  AUDIT_DIR,
  CORPUS_FILE,
  READER_FILE,
  TRACES_FILE,
  toReaderRun,
} from '../packages/simulator/src/index.ts';
import type { AuditTrace, CorpusRow } from '../packages/simulator/src/index.ts';

const TEMPLATE = path.join(import.meta.dirname, 'corpus-reader.template.html');
/** A JSON string in the template, so the template is itself a page that parses. */
const PLACEHOLDER = '"__CORPUS_JSON__"';

const lines = (text: string): string[] => text.split('\n').filter((line) => line.trim() !== '');

/** Missing traces are not an error: the page then says so, turn by turn. */
async function readTraces(file: string): Promise<Map<string, AuditTrace[]>> {
  const byRun = new Map<string, AuditTrace[]>();
  let text: string;
  try {
    text = await readFile(file, 'utf8');
  } catch {
    return byRun;
  }
  for (const line of lines(text)) {
    const { runId, trace } = JSON.parse(line) as { runId: string; trace: AuditTrace };
    const held = byRun.get(runId);
    if (held) held.push(trace);
    else byRun.set(runId, [trace]);
  }
  return byRun;
}

/** The reader page for the corpus in `corpusDir`. Returns where it was written and how many runs it holds. */
export async function writeCorpusReader(
  corpusDir: string,
): Promise<{ file: string; runs: number }> {
  const auditDir = path.join(corpusDir, AUDIT_DIR);
  const corpusText = await readFile(path.join(auditDir, CORPUS_FILE), 'utf8');
  const rows = lines(corpusText).map((line) => JSON.parse(line) as CorpusRow);
  const traces = await readTraces(path.join(auditDir, TRACES_FILE));

  const corpus = {
    // Names this corpus in the browser's storage, where the page keeps which runs were opened.
    id: createHash('sha256').update(corpusText, 'utf8').digest('hex').slice(0, 12),
    title: path.basename(path.resolve(corpusDir)),
    runs: rows.map((row) => toReaderRun(row, traces.get(row.runId) ?? [])),
  };
  // Inside a script element only `<` can end the element or open a comment,
  // so each one is written as its JSON escape: a backslash, then u003c.
  const json = JSON.stringify(corpus).replaceAll('<', `${String.fromCharCode(92)}u003c`);

  const template = await readFile(TEMPLATE, 'utf8');
  if (!template.includes(PLACEHOLDER)) {
    throw new Error(`corpus reader: ${TEMPLATE} has no ${PLACEHOLDER} to fill`);
  }
  const file = path.join(auditDir, READER_FILE);
  // A function, so `$` in a transcript is never read as a replacement pattern.
  await writeFile(
    file,
    template.replace(PLACEHOLDER, () => json),
  );
  return { file, runs: rows.length };
}
