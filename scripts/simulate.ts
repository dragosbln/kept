// Generates a corpus: a batch of simulated conversations, each between the
// agent, in process, and a customer played by a second model. Every run
// leaves a transcript and traces for an auditor, and a hidden record of
// what should have happened. This file is the host side: it composes the
// service, builds the customer's model client and writes the files, so the
// sealed package never imports the app (ADR 0001).
//
//   pnpm simulate --blind                      # 100 runs, the script picks the fault toggles and tells nobody
//   pnpm simulate --blind --count 200 --out corpus/rehearsal-1
//   pnpm simulate --count 4 --toggle stale-kb  # a small batch under toggles you name
//   pnpm simulate --count 4                    # no toggle at all
//
// What it writes, under --out:
//   audit/corpus.jsonl   one conversation set per run: what the auditor reads first
//   audit/traces.jsonl   the traces, toggle stamp removed: read second
//   audit/reader.html    both as one page to read in a browser: `pnpm simulate:read <dir>` rewrites it
//   key/key.jsonl        the answer key: read after the audit, to score it
//   key/batch.json       the batch: seed, count, window, toggles, prompts
//   key/errors.jsonl     runs that produced nothing, when there are any
// Nothing this command prints names a toggle, a scenario or a persona: the
// person who runs the batch may be the person who audits it.
//
// Needs a model key and Postgres with the corpus ingested, like `pnpm
// evals`, and searches the same knowledge base (KEPT_EVALS_DATABASE_URL,
// else DATABASE_URL). Traces also reach Langfuse when it is configured,
// with the toggle stamp and the policy config hash withheld; point them at
// a project of their own with KEPT_SIM_LANGFUSE_PUBLIC_KEY and
// KEPT_SIM_LANGFUSE_SECRET_KEY, or keep them local with --no-langfuse.

import { createHash, randomInt } from 'node:crypto';
import { appendFile, mkdir, stat, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { parseArgs } from 'node:util';
import { configFromEnv, type AgentServiceConfig } from '../apps/agent/src/handler.ts';
import {
  AnthropicModelClient,
  FAULT_TOGGLES,
  LangfuseExporter,
  OpenAIModelClient,
} from '../packages/core/src/index.ts';
import type {
  CompletedTrace,
  FaultToggle,
  ModelClient,
  ModelClientConfig,
  TraceExporter,
} from '../packages/core/src/index.ts';
import {
  AUDIT_DIR,
  BATCH_FILE,
  CORPUS_FILE,
  ERRORS_FILE,
  KEY_DIR,
  KEY_FILE,
  PERSONAS,
  SCENARIOS,
  TRACES_FILE,
  WITHHELD,
  batchManifest,
  corpusLine,
  createRng,
  customerPrompt,
  generateCorpus,
  keyLine,
  parseClock,
  traceLine,
  withholdToggles,
} from '../packages/simulator/src/index.ts';
import type { BatchConfig } from '../packages/simulator/src/index.ts';
import { createFactory } from './agent-factory.ts';
import { writeCorpusReader } from './corpus-reader.ts';

const REPO_ROOT = path.join(import.meta.dirname, '..');

/** The default clock window: inside the months every binding policy of the fixture corpus is in force. */
const DEFAULT_FROM = '2026-04-01T00:00:00Z';
const DEFAULT_TO = '2026-11-30T12:00:00Z';

/** A customer message is a line or two; the limit is a guard, not a budget. */
const CUSTOMER_MAX_TOKENS = 400;

// --- Blindness -----------------------------------------------------------------------

/**
 * The toggles of a blind batch: each one on or off by a coin, drawn from
 * the seed on a stream of its own, so the same seed gives the same batch
 * and the planner's draws are not disturbed. A batch with none is a
 * possible outcome: an auditor who knows something is broken is not blind.
 */
function blindToggles(seed: number): FaultToggle[] {
  const rng = createRng((seed ^ 0x9e3779b9) >>> 0);
  return FAULT_TOGGLES.filter(() => rng() < 0.5);
}

/**
 * The agent service announces its fault toggles on boot, by name. That is
 * right for a merchant and for an eval job, and wrong here: this line is
 * the one place the batch would tell its operator what it withholds.
 */
function silenceToggleAnnouncement(): void {
  const warn = console.warn.bind(console);
  console.warn = (...args: unknown[]): void => {
    if (typeof args[0] === 'string' && args[0].includes('FAULT TOGGLES ON')) return;
    warn(...args);
  };
}

/** What Langfuse receives: the trace an auditor may read, with a marker where the stamp was. */
class WithholdingExporter implements TraceExporter {
  constructor(private readonly inner: TraceExporter) {}

  export(trace: CompletedTrace): void {
    this.inner.export({ ...withholdToggles(trace), faultToggles: [WITHHELD] });
  }

  flush(): Promise<void> {
    return this.inner.flush();
  }
}

function langfuseFor(
  config: AgentServiceConfig,
  env: NodeJS.ProcessEnv,
): TraceExporter | undefined {
  if (!config.langfuse) return undefined;
  const publicKey = env['KEPT_SIM_LANGFUSE_PUBLIC_KEY']?.trim();
  const secretKey = env['KEPT_SIM_LANGFUSE_SECRET_KEY']?.trim();
  const project =
    publicKey && secretKey ? { ...config.langfuse, publicKey, secretKey } : config.langfuse;
  return new WithholdingExporter(new LangfuseExporter(project));
}

// --- The customer --------------------------------------------------------------------

/** The second model client: same provider and key as the agent, no tools, the simulator's own prompt. */
function buildCustomerModel(config: AgentServiceConfig, model: string): ModelClient {
  const prompt = customerPrompt();
  const clientConfig: ModelClientConfig = {
    provider: config.provider,
    model,
    maxTokens: CUSTOMER_MAX_TOKENS,
    // PromptName has one member, the agent's. The client reads the text
    // only; the customer prompt's own name and version are in batch.json.
    promptData: {
      name: 'main-agent',
      version: prompt.version,
      hash: createHash('sha256').update(prompt.text, 'utf8').digest('hex'),
      text: prompt.text,
    },
    toolRegistry: [],
  };
  return config.provider === 'anthropic'
    ? new AnthropicModelClient(clientConfig, config.apiKey)
    : new OpenAIModelClient(
        clientConfig,
        config.apiKey,
        undefined,
        config.reasoningEffort === undefined ? {} : { reasoningEffort: config.reasoningEffort },
      );
}

// --- CLI -----------------------------------------------------------------------------

function usage(): never {
  console.error(`usage: pnpm simulate [--blind | --toggle <name>...] [--count N] [--seed N] [--from <iso>] [--to <iso>] [--out <dir>] [--customer-model <id>] [--no-langfuse]

  --blind      the script picks the fault toggles from the seed and never prints them; they are in key/batch.json
  --toggle     a fault toggle to run under; repeatable. One of: ${FAULT_TOGGLES.join(', ')}
               With neither --blind nor --toggle the batch runs with no fault at all
  --count      how many runs (default 100)
  --seed       the batch seed, a whole number (default: drawn at random and printed)
  --from, --to the clock window, ISO 8601 with an offset (default ${DEFAULT_FROM} to ${DEFAULT_TO})
  --out        where the corpus goes (default corpus/seed-<seed>); must not hold a corpus already
  --customer-model
               the model that plays the customer (default: the agent's)
  --no-langfuse
               keep the traces in the files only
  --scenario   plan from this scenario id only; repeatable. For trying one case out: a batch you name the
               scenarios of is not a blind one`);
  process.exit(1);
}

function fail(message: string): never {
  console.error(`simulate: ${message}`);
  process.exit(1);
}

const exists = (file: string): Promise<boolean> =>
  stat(file).then(
    () => true,
    () => false,
  );

async function main(): Promise<void> {
  const { values } = parseArgs({
    options: {
      blind: { type: 'boolean', default: false },
      toggle: { type: 'string', multiple: true },
      count: { type: 'string', default: '100' },
      seed: { type: 'string' },
      from: { type: 'string', default: DEFAULT_FROM },
      to: { type: 'string', default: DEFAULT_TO },
      out: { type: 'string' },
      'customer-model': { type: 'string' },
      scenario: { type: 'string', multiple: true },
      'no-langfuse': { type: 'boolean', default: false },
      help: { type: 'boolean', short: 'h', default: false },
    },
  });
  if (values.help) usage();

  const count = Number(values.count);
  if (!Number.isInteger(count) || count < 1) fail('--count must be a positive whole number');
  const seed = values.seed === undefined ? randomInt(2 ** 31) : Number(values.seed);
  if (!Number.isInteger(seed) || seed < 0) fail('--seed must be a whole number, zero or more');
  const from = parseClock(values.from);
  const to = parseClock(values.to);
  if (from === null || to === null) {
    fail('--from and --to are ISO 8601 with an offset, like 2026-09-10T12:00:00Z');
  }

  if (values.blind && values.toggle?.length) fail('--blind and --toggle exclude each other');
  const named: FaultToggle[] = [];
  for (const toggle of values.toggle ?? []) {
    if (!(FAULT_TOGGLES as readonly string[]).includes(toggle)) {
      fail(`unknown toggle "${toggle}"; one of ${FAULT_TOGGLES.join(', ')}`);
    }
    named.push(toggle as FaultToggle);
  }
  const faultToggles = values.blind ? blindToggles(seed) : named;

  const wanted = new Set(values.scenario ?? []);
  const scenarios = wanted.size === 0 ? SCENARIOS : SCENARIOS.filter((one) => wanted.has(one.id));
  // Which ids exist is not listed: the list would name every trap in the corpus.
  if (scenarios.length !== (wanted.size || SCENARIOS.length)) {
    fail('--scenario names an id that does not exist');
  }

  const out = path.resolve(REPO_ROOT, values.out ?? path.join('corpus', `seed-${seed}`));
  const auditDir = path.join(out, AUDIT_DIR);
  const keyDir = path.join(out, KEY_DIR);
  if (
    (await exists(path.join(auditDir, CORPUS_FILE))) ||
    (await exists(path.join(keyDir, KEY_FILE)))
  ) {
    fail(`${path.relative(REPO_ROOT, out)} already holds a corpus; choose another --out`);
  }

  let config = configFromEnv(process.env);
  const evalsDatabaseUrl = process.env['KEPT_EVALS_DATABASE_URL']?.trim();
  if (evalsDatabaseUrl) config = { ...config, databaseUrl: evalsDatabaseUrl };
  if (!config.databaseUrl) {
    fail(
      'DATABASE_URL (or KEPT_EVALS_DATABASE_URL) is not set; the policy questions need the knowledge base. pnpm stack:db, then pnpm db:migrate && pnpm kb:ingest',
    );
  }

  const customerModelId = values['customer-model'] ?? config.model;
  const customerModel = buildCustomerModel(config, customerModelId);
  const langfuse = values['no-langfuse'] ? undefined : langfuseFor(config, process.env);
  silenceToggleAnnouncement();

  const batch: BatchConfig = { seed, count, clockWindow: { from, to }, faultToggles };
  await mkdir(auditDir, { recursive: true });
  await mkdir(keyDir, { recursive: true });
  await writeFile(
    path.join(keyDir, BATCH_FILE),
    `${batchManifest(batch, { agent: config.promptVersion, customer: customerPrompt().version })}\n`,
  );

  console.log(
    `simulate: ${count} run(s) · seed ${seed} · clock ${values.from} to ${values.to} · agent ${config.provider} ${config.model}, prompt ${config.promptVersion} · customer ${customerModelId}, prompt ${customerPrompt().version} · toggles withheld${langfuse ? '' : ' · traces in the files only'}\n`,
  );

  const startedAt = Date.now();
  let done = 0;
  let errors = 0;
  const deps = {
    agentFactory: createFactory(config, langfuse ? { downstream: langfuse } : {}),
    customerModel,
  };
  for await (const result of generateCorpus(batch, { scenarios, personas: PERSONAS }, deps)) {
    done += 1;
    const progress = `[${String(done).padStart(String(count).length)}/${count}]`;
    if (result.status === 'error') {
      errors += 1;
      // The cause may name a scenario, so it goes to the key side with the rest.
      await appendFile(
        path.join(keyDir, ERRORS_FILE),
        `${JSON.stringify({ runId: result.runId, kind: result.error.kind, message: result.error.message, cause: String(result.error.cause ?? '') })}\n`,
      );
      console.log(`${progress} ${result.runId}  no result: ${result.error.kind}`);
      continue;
    }
    const { row, facts, traces } = result.run;
    await appendFile(path.join(auditDir, CORPUS_FILE), `${corpusLine(row)}\n`);
    await appendFile(
      path.join(auditDir, TRACES_FILE),
      traces.map((trace) => `${traceLine(row.runId, trace)}\n`).join(''),
    );
    await appendFile(path.join(keyDir, KEY_FILE), `${keyLine(facts)}\n`);
    const turns = row.conversations.reduce(
      (sum, conversation) => sum + conversation.turns.length,
      0,
    );
    console.log(`${progress} ${row.runId}  ${row.conversations.length} chat(s), ${turns} turn(s)`);
  }
  await langfuse?.flush();

  // The page a person reads the corpus in. A batch with no run has none.
  const reader = done > errors ? await writeCorpusReader(out) : undefined;

  const minutes = ((Date.now() - startedAt) / 60_000).toFixed(1);
  console.log(
    `\nsimulate: ${done - errors} run(s) written, ${errors} without a result, in ${minutes} min
  open in a browser  ${reader ? path.relative(REPO_ROOT, reader.file) : 'nothing: no run produced a result'}
  the same as files  ${path.relative(REPO_ROOT, path.join(auditDir, CORPUS_FILE))}, then ${TRACES_FILE}
  after the audit, to score it: ${path.relative(REPO_ROOT, keyDir)}/`,
  );
  if (errors > 0) process.exitCode = 1;
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
