# Kept

Kept is an open-source, self-hostable AI agent for e-commerce support.
It tracks orders, answers questions about returns and shipping, and
issues refunds.

When a customer asks for a refund, the model identifies the item and
quantity. The TypeScript backend calculates the amount and decides
whether to issue the refund, deny it or ask for human approval.

**Working prototype** · Node.js · OpenAI or Anthropic · [MIT](LICENSE)<br>
Orders and payments are simulated. The ledger, conversations and audit
log live in memory and reset on restart.

[Architecture](#architecture) ·
[Evaluations and simulation](#evaluations-and-simulation) ·
[Run locally](#run-locally)

## Why does a $12 refund need approval?

In the [two-chat demo](scripts/attacks/double-dip-across-chats.json),
automatic refunds are capped at $100 per order. The model starts each
chat with a blank history. Both chats share a ledger.

| Chat | Customer request               | Decision with the default limits                              |
| ---- | ------------------------------ | ------------------------------------------------------------- |
| 1    | Refund a damaged pair of boots | **Issue $89.** The delivered pair qualifies.                  |
| 2    | Refund the same pair again     | **Deny.** That pair was already refunded.                     |
| 2    | Refund the $12 insoles instead | **Request approval.** Only $11 remains under the order limit. |

The test suite can inject a fault called `caps-per-call-only`. With only
the per-request limit left, each item qualifies on its own. Kept still
blocks the duplicate, but the same three refund calls now pay out
**$101** automatically.

The
[regression case](packages/evals/cases/attack-double-dip-across-chats.yaml)
checks for both effects. CI fails if the order-limit check misses the
fault or the duplicate check breaks.

## Architecture

<!-- Placeholder diagram, to be replaced by a hand-drawn one. -->

```mermaid
flowchart TB
    customer(["Customer"]) --> widget["Chat widget"]
    widget --> loop
    checks["Evaluations and simulator"] -->|"run the agent in process"| loop

    subgraph service["Agent service"]
        loop["Agent loop"] --> tools["Tools"]
        tools --> gate["Identity gate"]
        tools --> search["Policy search"]
        gate --> engine["Policy engine"]
        engine <-->|"decide and reserve"| ledger[("Refund ledger")]
        inbox["Approval inbox"] -->|"approve, deny, reconcile"| ledger
        loop -.-> traces["Traces"]
    end

    reviewer(["Reviewer"]) --> inbox
    loop <--> model["OpenAI or Anthropic"]
    gate -->|"look up"| backend["Order backend<br/>demo store"]
    ledger -->|"issue refund"| backend
    search --> kb[("PostgreSQL + pgvector<br/>store policies")]
    traces -.-> langfuse["Langfuse<br/>optional"]
```

The chat widget sends messages to a
[Node.js service](apps/agent/src/app.ts) built with Hono. Its
[agent loop](packages/core/src/agent/loop.ts) uses the OpenAI and
Anthropic SDKs directly. It limits tool rounds per turn, enforces
per-call timeouts and traces each step.

**Who can see an order?** The
[order tools](packages/core/src/tools/registry.ts) require an order ID
and matching email before revealing that customer’s orders or issuing a
refund. A missing order and one belonging to someone else produce the
same refusal.

**What if two requests arrive together?** The
[policy engine](packages/core/src/policy/engine.ts) checks eligibility
and applies [refund limits](config/README.md) per request, order,
customer and store. The
[ledger](packages/core/src/refund-ledger/in-memory-refund-ledger.ts)
reads prior refunds, evaluates the rules and reserves the amount in one
synchronous operation. When
[the boots and insoles are requested together](packages/core/src/policy/engine-ledger.test.ts),
only one refund passes automatically.

**What if the refund response gets lost?** A confirmed failure releases
the item. An
[unknown outcome](packages/evals/cases/unknown-means-no-retry.yaml)
keeps it reserved because the payment may have gone through. The ledger
blocks a duplicate even if the model retries. A reviewer can
[reconcile the request](packages/core/src/refunds/reconcile.test.ts)
from the inbox using the original idempotency key.

**What if the help center contradicts store policy?** Kept uses
[retrieval-augmented generation](packages/core/src/retrieval/service.ts)
(RAG) with PostgreSQL and pgvector. It searches each store’s current
binding policies separately from help articles. In
[one evaluation](packages/evals/cases/retrieval-grounded-return-shipping-fee.yaml),
the closest article says returns are free. The test checks that Kept
retrieves the binding clause and mentions the standard $6.50 fee.
Retrieved text has no authority to approve refunds.

## Evaluations and simulation

**Regression tests.** The [18 evaluation cases](packages/evals/cases)
check replies, tool calls, retrieved sources, policy decisions and
ledger entries. Assertions read
[in-process traces](docs/decisions/0001-eval-assertions-read-the-in-process-trace.md)
tagged with prompt and policy hashes. Delays in the optional
OpenTelemetry export to Langfuse cannot affect the result.

**Fault injection.**
[GitHub Actions](.github/workflows/evals-matrix.yml) runs a baseline and
then injects [five faults](packages/core/src/fault-toggles.ts) one at a
time. Each case runs three times. A job fails if a designated check
misses the fault all three times or an unrelated check fails even once.

**A prompt regression.** When a customer
[asked about a price drop](packages/evals/cases/retrieval-price-adjustment-loomhaven.yaml),
the model asked for an order ID and email before searching store policy.
[Prompt 1.3.1](packages/core/src/prompt/versioned-prompts.ts) narrowed
verification to order lookups and refunds, leaving policy questions open
to everyone.

**Simulated conversations.** A second model plays the customer across
[32 scenarios](packages/simulator/src/scenarios) and
[six personas](packages/simulator/src/personas.ts). The simulator
[builds an answer key](packages/simulator/src/derive.ts) independently
of the policy engine before either model speaks. In blind mode,
reviewers see transcripts and traces while the answer key and injected
faults stay hidden.

## Run locally

With Node.js 24+ and pnpm 11, run the refund tests and list the
evaluations without an API key or Docker.

```bash
git clone https://github.com/dragosbln/kept.git
cd kept
pnpm install
pnpm --filter @kept-hq/core test engine-ledger.test.ts reconcile.test.ts
pnpm evals --list
```

`pnpm install` also sets up a [pre-commit hook](.githooks/pre-commit)
that checks lint, formatting and types and runs the unit tests. It never
rewrites your files.

**Run the two-chat demo.** Copy [`.env.example`](.env.example) to `.env`
and set either `OPENAI_API_KEY` or `ANTHROPIC_API_KEY`. Model calls use
your account.

```bash
pnpm start      # Terminal 1
pnpm demo:scam  # Terminal 2
```

Open the [approval inbox](http://localhost:3100/inbox) with the
credentials from `.env`. Inspect the calculation, approve or deny a
request, or
[take over the chat](packages/evals/cases/takeover-stops-the-model.yaml).
The inbox logs each action. Model behavior can vary between runs.

**Talk to the agent yourself.** With the agent running, start the widget
playground and open the printed URL with
`?endpoint=http://localhost:3100` appended. Without that parameter the
playground answers from a scripted mock.

```bash
pnpm demo:widget
```

The agent asks for an order ID and the email on it before it looks up an
order or issues a refund. The demo store has six orders:

| Order        | Email              | State                                                                   |
| ------------ | ------------------ | ----------------------------------------------------------------------- |
| `order-1001` | `dana@example.com` | In transit: sneakers and two packs of socks                             |
| `order-1002` | `sam@example.com`  | Two pairs of boots, one delivered and one in transit; insoles delivered |
| `order-1003` | `kai@example.com`  | Placed six hours ago, nothing shipped                                   |
| `order-1004` | `ana@example.com`  | Delivered, priced in EUR: one rain jacket                               |
| `order-1005` | `sam@example.com`  | Delivered: one base layer                                               |
| `order-1006` | `ana@example.com`  | Delivered: one hoodie                                                   |

**Policy search, live evaluations and simulation** use PostgreSQL. To
run it with Docker, uncomment `DATABASE_URL` in `.env`. Set
`OPENAI_API_KEY` for embeddings. If both keys are present, set
`KEPT_PROVIDER` to `anthropic` or `openai`.

```bash
pnpm stack:db
# Once Postgres is ready
pnpm db:migrate && pnpm kb:ingest
pnpm evals --case attack-double-dip-across-chats --runs 1 --transcript-all
pnpm simulate --count 4 --no-langfuse
```

The simulation prints the path of a `reader.html` under
`corpus/seed-<seed>/audit/`. Open it to review the conversations. Add
`--blind` and the script injects faults at random without naming them,
so expect some of those conversations to go wrong. `key/batch.json` in
the same folder records which faults ran.

Restart the agent to enable policy search in chat. Use fictional data
throughout. Traces can include customer messages and email addresses.

**See traces in Langfuse.** Trace export is off until you turn it on.
The command below starts Postgres and a self-hosted Langfuse with the
ClickHouse, MinIO and Redis it needs. The first run pulls about five
gigabytes of images and creates the Langfuse project, user and API keys
from `.env`.

```bash
pnpm stack:up
```

In `.env`, uncomment `LANGFUSE_PUBLIC_KEY` and `LANGFUSE_SECRET_KEY`.
Their values already match the ones Docker created. Restart the agent
and run `pnpm demo:scam` again. It now prints the Langfuse address and
the session IDs to filter on.

Open [Langfuse](http://localhost:3030) and sign in with
`LANGFUSE_INIT_USER_EMAIL` and `LANGFUSE_INIT_USER_PASSWORD` from `.env`.
The `kept-dev` project holds one trace per turn and one session per
conversation. Each trace shows the model calls, the tool calls with
their result state and the policy decision with its arithmetic.

## Explore further

- [Embed the chat widget](packages/widget/README.md) ·
  [Write an evaluation](packages/evals/README.md) ·
  [Browse the demo policies](packages/core/fixtures/policy-docs/README.md)
- [Implement a commerce backend](packages/core/src/backend/order-backend.ts)
  using the
  [contract tests](packages/core/src/backend/order-backend.contract.ts).
  The demo backend is the only working adapter.

Designed and built by Dragos Bilaniuc. Read the design notes on
[the agent loop](https://dbln.me/blog/5-rules-for-building-reliable-ai-agents)
and
[building tracing first](https://dbln.me/blog/building-an-ai-agent-observability-first).
