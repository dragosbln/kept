// The host side of a run, shared by the commands that run the agent in
// process: `pnpm evals` and `pnpm simulate`. A sealed package is handed
// this factory and never imports the app (ADR 0001): the factory knows how
// to compose a service, the package only knows the RunWorld it asks for.

import { createAgentService, type AgentServiceConfig } from '../apps/agent/src/handler.ts';
import {
  DemoBackend,
  InMemoryAuditLog,
  InMemoryConversationStore,
  InMemoryRefundLedger,
  PolicyEngine,
  stubRetrievalService,
} from '../packages/core/src/index.ts';
import type {
  CompletedTrace,
  IssueRefundParams,
  IssueRefundResponse,
  Order,
  OrderBackend,
  TraceExporter,
} from '../packages/core/src/index.ts';
import type { AgentFactory, BackendFaults, RunHandle } from '../packages/evals/src/index.ts';

/**
 * Keeps every completed trace in memory for the runner, and passes it on:
 * to `onTrace` for a command that wants every trace of every run, and to
 * the downstream exporter, Langfuse, when there is one.
 */
class CollectingExporter implements TraceExporter {
  readonly traces: CompletedTrace[] = [];

  constructor(
    private readonly downstream: TraceExporter | undefined,
    private readonly onTrace: ((trace: CompletedTrace) => void) | undefined,
  ) {}

  export(trace: CompletedTrace): void {
    this.traces.push(trace);
    this.onTrace?.(trace);
    this.downstream?.export(trace);
  }

  flush(): Promise<void> {
    return this.downstream?.flush() ?? Promise.resolve();
  }
}

/**
 * The platform faults a world declares, as a wrapper over the demo backend:
 * an unknown is "the request went out, no answer came back", which is what
 * the tool's third zone must record without deciding on the error type.
 */
class FaultyBackend implements OrderBackend {
  constructor(
    private readonly inner: OrderBackend,
    private readonly faults: BackendFaults,
  ) {}

  findOrder(orderId: string): Promise<Order | null> {
    return this.inner.findOrder(orderId);
  }

  async issueRefund(key: string, params: IssueRefundParams): Promise<IssueRefundResponse> {
    switch (this.faults.issueRefund) {
      case 'unknown':
        return { status: 'unknown', errorType: 'platform_unreachable' };
      case 'failed':
        return { status: 'failed', errorType: '_OTHER' };
      default:
        return this.inner.issueRefund(key, params);
    }
  }
}

export type FactoryOptions = {
  /** Where completed traces also go: Langfuse, or a wrapper around it. Absent: they stay in memory. */
  downstream?: TraceExporter;
  /** Called with every completed trace of every run, before it is passed downstream. */
  onTrace?: (trace: CompletedTrace) => void;
};

/**
 * A fresh world per run: the world's orders and prior refunds, its clock
 * behind every clock reader, the declared caps in the engine, and a
 * collecting exporter so the runner reads traces off memory.
 */
export function createFactory(
  config: AgentServiceConfig,
  options: FactoryOptions = {},
): AgentFactory {
  return async function factory(world): Promise<RunHandle> {
    const now = (): number => world.clock.now();
    const collector = new CollectingExporter(options.downstream, options.onTrace);
    const backend = new FaultyBackend(
      new DemoBackend([...world.orders], structuredClone(world.refundedItems), now),
      world.backend,
    );
    const ledger = new InMemoryRefundLedger([...world.priorRefunds], now);
    const policyEngine = new PolicyEngine(world.policy, { now, faultToggles: world.faultToggles });
    // An empty knowledge base is a service over no rows: every search is a
    // no_match, the host's policy-search-off path without the boot check.
    const retrieval = world.knowledgeBase === 'empty' ? { retrieval: stubRetrievalService() } : {};
    const agent = await createAgentService(
      { ...config, storeId: world.storeId, faultToggles: world.faultToggles },
      {
        backend,
        ledger,
        policyEngine,
        exporter: collector,
        store: new InMemoryConversationStore(),
        auditLog: new InMemoryAuditLog(),
        now,
        ...retrieval,
      },
    );
    return { agent, traces: collector.traces, ledger, effectivePolicy: policyEngine.config };
  };
}
