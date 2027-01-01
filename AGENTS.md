# Kept

Open-source, self-hostable post-purchase support agent for e-commerce
(WISMO, returns, refunds) with the trust layer as the product: approval
queue, composed caps, idempotency, audit trail, versioned prompts, CI
evals, tracing, fault-injection toggles. TypeScript. MIT. Medusa-first
adapter over a platform-agnostic core.

## Repo shape

pnpm monorepo, packages ship under the `@kept-hq` npm scope (`@kept`
was already taken on npm — see `internal/registrations.md`):
`@kept-hq/core` · `@kept-hq/adapter-medusa` · `@kept-hq/widget` ·
`@kept-hq/evals` · `@kept-hq/simulator`. Apps: approval inbox + admin
(Next.js), agent service (Node/Hono). Product name stays "Kept" in all
user-facing copy; the scope is packaging, not brand.

## Engineering conventions

- The agent loop is hand-rolled on the provider SDK behind a thin
  `ModelClient` interface — no agent frameworks.
- Deterministic first: safety checks live in the tool/policy layer,
  never only in the prompt. Tool results distinguish ok / failed /
  unknown. All writes carry idempotency keys.
- Tracing before features: OTel GenAI conventions + Langfuse; every
  conversation is a trace; prompt hash + config stamped on every one.
- Evals are YAML cases run by our own runner; assertions may inspect
  trace internals. 3× stability rule; flaky cases are quarantined the
  day they flake. The CI fault-toggle matrix (faults off → green, each
  fault on → specific reds) must stay meaningful.
- **Langfuse is a sink for humans, not a source for machines** (locked;
  see `docs/decisions/0001-eval-assertions-read-the-in-process-trace.md`).
  Eval assertions read the in-process Trace/span model, never the
  Langfuse API. The runner executes the agent in-process, and assertion
  types take our Trace model as input — not Langfuse response shapes.
  The eval suite and the fault-toggle matrix must run with Postgres
  alone, no Langfuse containers. Exporter coverage lives in exactly one
  smoke test outside the matrix, which is the only code in the repo
  permitted to touch the Langfuse read API.
- Postgres + pgvector, Drizzle. One database, boring.

## Delivery contract (interim)

These rules apply to every agent session working in this repository.

1. **Spec first.** Work starts from a spec in `docs/specs/` that the
   maintainer has approved. No code before that. The spec names the files
   each slice may touch; stay inside them, or stop and ask.
2. **Tests before code, by another session.** Tests and expected-output
   files for a slice are written from the spec and committed before the
   implementation. The session that implements does not edit them.
3. **Checks change only with a reason.** Existing tests, test helpers,
   fixtures, eval cases, the quarantine file, fault toggles and workflows
   change only when the spec says so, with a reason per change in the PR.
4. **A red check is a finding.** Read the transcript and report the cause.
   Never reword a case, a prompt or an expectation to get green. Customer
   messages in eval cases are frozen once written.
5. **The PR says what is proven and what is not.** Follow the PR template:
   spec, invariants touched, evidence, what was not verified.
6. **The maintainer merges.** Agents do not merge, push to `main`, change
   repository settings, or start paid eval runs beyond the spec's budget.
7. **Stop at a stop condition.** When the spec's stop condition is met, or
   a rule here blocks the work, stop and report. Do not work around it.

### Code that needs particular care

- **Oracle code** (the checks; a mistake here hides other mistakes):
  `packages/evals/`, every `*.test.ts` and `*.contract.ts`,
  `packages/core/src/fault-toggles.ts`, the trace model, the simulator's
  answer key, `scripts/evals*.ts`, `.github/workflows/`.
- **Consequence code** (a mistake here moves money, discloses data or
  makes a false promise): policy, refund ledger, refunds, identity, tools,
  agent loop, retrieval, inbox, backend, the prompt, the agent host.

A change in either list is named as such in the spec and in the PR.

## Private material

- Never commit anything from `internal/` or the journal; they are
  gitignored on purpose. This repository is public and git history is
  forever.
