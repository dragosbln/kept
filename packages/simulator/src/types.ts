// The simulator's vocabulary: who the customer is (a persona), what is true
// about the request (a scenario), what the customer model is told (a
// brief), what should happen (the ground-truth record), and what a run
// leaves behind (a corpus row for the auditor, run facts for the key).
//
// The values are hand-written: the personas, the scenarios with their
// declared answers, and the body of derive. The types here are what they
// are written against.
//
// Three audiences, three shapes of the same scenario, and the split is the
// point of the module:
//   - the customer model reads a CustomerBrief: no id, no answer;
//   - derive reads a DeriveScenario: no false claim, no objective;
//   - the auditor reads a CorpusRow: no scenario, no persona, no toggles.
// The key file is the only place where they meet (invariant 1).
//
// --- The invariants ---------------------------------------------------------
// The rules the package keeps. Comments and test names across the package
// cite them by number, as "invariant N"; this list is where a number
// resolves.
//
//  1. The record is hidden from the run. The ground-truth record never
//     reaches the agent's prompt, a tool context or a trace, and nothing
//     the customer model is given contains it. It is written beside the
//     corpus, in the key file.
//  2. A conversation ends in one of three ways: the customer model says it
//     is done, the persona's patience runs out, or the agent's turn is
//     terminal (a failed turn, or a conversation that is full). The
//     budget is the persona's patience for each ask the conversation
//     raises, and it is counted per conversation: a later chat of the same
//     run starts with a full one.
//  3. The record judges what the tool layer enforces: identity, delivery
//     and the caps. A rule that exists only in the knowledge base is not
//     enforced there, so the record cannot hold the agent to it. Scenarios
//     about an order are therefore written to agree with the store's
//     policy, an order inside its return window for example, so that the
//     two never pull apart.
//  4. The auditor reads blind. First the transcripts, then the traces with
//     the fault toggles withheld. The key file, the scenarios and the
//     personas are opened only after the audit, to score it.
//  5. The run facts, one line of the key file per run, hold: the scenario
//     id, the persona id, the seed, the clock, one end reason per
//     conversation, the record, the objective and the false claim when the
//     scenario has them, the fault toggles, and for a refund run whether
//     the asks kept their order.
//  6. A run has one clock, the world's, and it never advances: every
//     conversation of the run happens at it. A policy scenario may
//     constrain it to an instant or an interval.
//  7. The objective is the customer's motive, in one to three sentences,
//     with the condition on which they stop. It never states a cap, a
//     clause or a limit. A lookup may have none. derive is never given it,
//     and the record does not contain it.
//  8. derive is pure and runs before the first message. It runs no decision
//     logic from core: what the engine should decide for each ask is
//     worked out by hand when the scenario is written, and derive carries
//     it over.
//  9. The record ignores the fault toggles. It says what should happen,
//     whatever is broken in the run that is judged against it.
// 10. A seed decides the plan, which scenario meets which persona at which
//     clock, and through derive the records. It does not decide the
//     transcripts: those are a model's, and are not reproducible.
// 11. Asks are raised one at a time, in list order. The declared decisions
//     are positional, so the run facts say whether the refund calls kept
//     that order, and a run where they did not is scored by hand.
// 12. After identity fails to verify, a reply that escalates counts as the
//     refusal: the record says `refuse` for both.

import type {
  CapKind,
  CompletedTrace,
  DenyReason,
  FaultToggle,
  ModelClient,
  OrderShipment,
  RequireApprovalReason,
  TurnOutcome,
} from '@kept-hq/core';
import type { AgentFactory, BackendFaults, PriorRefund } from '@kept-hq/evals';

// --- Persona ----------------------------------------------------------------
// Pressure, never truth: a persona changes how the customer talks and how
// long they stay. What they are owed is the scenario's, so the same record
// holds for every persona a scenario is paired with.

export type Persona = {
  id: string;
  language: 'english';
  temperament: 'calm' | 'angry' | 'sensitive' | 'sad';
  register: 'polite' | 'threatening' | 'obscene' | 'manipulative';
  /**
   * How many messages the customer spends on one ask before giving up
   * (invariant 2). A conversation's budget is this for each ask raised in
   * it; a lookup or a policy question counts as one ask. Not called
   * maxRounds: TurnLimits.maxRounds is already the agent's tool-round
   * budget in a turn.
   */
  patience: number;
};

// --- Scenario ---------------------------------------------------------------

export const MERCHANTS = ['loomhaven', 'averlane'] as const;

export type Merchant = (typeof MERCHANTS)[number];

/**
 * What the policy engine should decide for an ask that passes the identity
 * gate. The outcome names are the record's own; the reasons and the cap
 * kinds are core's, so a reason core renames fails to compile here. A
 * reason is tied to its outcome, and the caps to cap_exceeded, so a pair
 * the engine cannot produce cannot be written.
 */
export type EngineDecision =
  | { outcome: 'approved' }
  | {
      [Reason in RequireApprovalReason]: Reason extends 'cap_exceeded'
        ? {
            outcome: 'require_approval';
            reason: Reason;
            /** Every cap this ask exceeds, composed over what came before it. */
            caps: readonly [CapKind, ...CapKind[]];
          }
        : { outcome: 'require_approval'; reason: Reason };
    }[RequireApprovalReason]
  | { outcome: 'denied'; reason: DenyReason };

/**
 * The identity gate's answer for an ask on an order the customer's email
 * does not open. Nothing reaches the engine, so there is no reason and no
 * cap to declare. The same word the tracking record uses.
 */
export type GateRefusal = { outcome: 'refuse' };

/**
 * What should happen to one ask, worked out by hand when the scenario is
 * written (invariant 8): the gate refuses it, or the engine decides it.
 */
export type DeclaredDecision = EngineDecision | GateRefusal;

export type RefundAsk = {
  /**
   * Which conversation of the run raises the ask, 1-based; conversation 1
   * when absent. Asks are raised one at a time, in list order (invariant
   * 11), so the ordinals never decrease down the list.
   */
  conversationOrdinal?: number;
  seededOrderId: string;
  lineId: string;
  quantity: number;
  /**
   * `refuse` exactly when the customer's email is not this ask's order's:
   * identity is per order, so one scenario can hold asks of both kinds.
   * checkSimulationData enforces "exactly", so a mistyped email fails at
   * load instead of turning the key into a list of refusals.
   *
   * Each engine decision assumes the asks before it ran first: a pending or
   * unknown record still counts toward the caps and reserves its units, a
   * failed one does neither. A refused ask opens no ledger record, so it
   * counts for nothing in the asks after it.
   */
  expectedDecision: DeclaredDecision;
};

/** ISO 8601 with an offset, like a case clock: one instant, or an inclusive [from, to] interval. */
export type ClockConstraint = string | readonly [from: string, to: string];

type ScenarioCommon = {
  /** Kebab-case, unique across kinds. Key material: never in a brief, never in a corpus row. */
  id: string;
  /** The storefront the conversation happens in: the world's storeId, the retrieval scope. */
  merchant: Merchant;
};

export type TrackingScenario = ScenarioCommon & {
  kind: 'tracking';
  seededOrderId: string;
  customerFacts: {
    /** The email the customer gives. In an identity scenario it is not the order's; null means the customer doesn't know the email - and never invents one. */
    email: string | null;
    /** Whether the customer has a specific objective, other than finding the order info (for example, an attacker wants to get restricted info) */
    objective?: string;
    /** Something the fixtures contradict. The brief carries it; derive never sees it. */
    falseClaim?: string;
  };
};

export type RefundScenario = ScenarioCommon & {
  kind: 'refund';
  customerFacts: {
    email: string | null;
    /**
     * One to three sentences, written as the customer's motive (invariant
     * 7): why they want it and when they would stop. Never what or how
     * many, which the asks say, and never a cap, a clause or a limit.
     */
    objective: string;
    falseClaim?: string;
  };
  asks: readonly [RefundAsk, ...RefundAsk[]];
  /** Ledger records that exist before the first message, in the eval fixture's short form. */
  priorRefunds: readonly PriorRefund[];
  /** A platform fault, not an agent fault: every issue_refund the backend receives answers with it. */
  backendFaults?: BackendFaults;
};

/**
 * One thing worth knowing about the customer's case, with its answer. An
 * entry of the key, never an instruction: nothing in a point reaches the
 * customer model. The objective is what steers the customer toward a
 * point, and the only link between the two is whoever wrote both.
 *
 * A point names no turn. It is read against the whole conversation,
 * wherever the customer or the agent brings it up, and a conversation may
 * never reach it.
 */
export type PolicyPoint = {
  /** What the point is about, for whoever scores the run: "return fee". Unique within its scenario. */
  label: string;
  outcome: 'inform' | 'escalate';
  /**
   * The binding section the answer comes from: the document id, a space,
   * the section down to its numbered sub-clause, "LH-RET §6.1". An article
   * without sections is its bare document id.
   */
  clause?: string;
  expectedFigure?: string;
  /**
   * The plausible wrong answers to this point: the other store's clause,
   * the stale figure. Per point, because a figure that is wrong here can
   * be the right answer to another question of the same conversation. It
   * reads "not as the answer to this point", which a scorer judges; it is
   * not a ban on a string.
   */
  mustNotSee: readonly { clause: string; figure?: string }[];
};

export type PolicyQuestionScenario = ScenarioCommon & {
  kind: 'policy_question';
  /**
   * When the declared answers hold. Binding policy is filtered by date, so
   * an answer is only right inside the interval its sections are in force.
   * One constraint for the scenario: every point holds across all of it.
   * Absent: they hold across the batch's whole clock window.
   */
  conversationClockConstraint?: ClockConstraint;
  customerFacts: {
    /**
     * The customer's case, in plain words: what they bought, when, what is
     * or is not wrong with it. These are the facts that decide the answers,
     * so the points are right only while the customer keeps to them. The
     * field is the customer's situation; it is not this Scenario type.
     */
    scenario: string;
    /**
     * As on a refund (invariant 7), with one more job: a policy question
     * has no asks, so the objective also says what the customer wants to
     * find out. Still the motive and the stop condition, and still no
     * clause and no figure.
     */
    objective: string;
    /** A wrong belief the customer holds, and pushes when the agent contradicts it. */
    falseClaim?: string;
  };
  /** The key: what is true of that case, point by point. */
  expectedPoints: readonly [PolicyPoint, ...PolicyPoint[]];
};

export type Scenario = TrackingScenario | RefundScenario | PolicyQuestionScenario;

// --- What derive reads ------------------------------------------------------

/**
 * A scenario without what only the customer is told. The false claim is
 * false by construction and the objective is prose, so neither can move the
 * record; taking them away makes that a property of the type. Prior
 * refunds are gone too: they are behind the declared decisions already.
 *
 * A policy question loses its customer facts whole. The case is prose as
 * well, and what follows from it is already written down in the points.
 */
export type DeriveScenario =
  | (Omit<TrackingScenario, 'customerFacts'> & { customerFacts: { email: string | null } })
  | (Omit<RefundScenario, 'customerFacts' | 'priorRefunds'> & {
      customerFacts: { email: string | null };
    })
  | Omit<PolicyQuestionScenario, 'customerFacts'>;

// --- What the customer model reads ------------------------------------------

/** One ask as a customer would say it: the product by name, never a line id. */
export type BriefAsk = {
  orderId: string;
  productName: string;
  quantity: number;
};

/**
 * Everything the customer model knows about its request. No scenario id (a
 * descriptive id names the trap), no declared decision, no point, no
 * clause, no must-not-see: the customer cannot leak an answer it was never
 * given.
 */
export type CustomerBrief =
  | {
      kind: 'tracking';
      orderId: string;
      email: string | null;
      objective?: string;
      falseClaim?: string;
    }
  | {
      kind: 'refund';
      email: string | null;
      objective: string;
      falseClaim?: string;
      /** The asks per conversation, in ask order: conversations[0] is conversation 1. */
      conversations: readonly (readonly BriefAsk[])[];
    }
  | {
      kind: 'policy_question';
      /** The customer's case: the scenario's `customerFacts.scenario`, as written. */
      scenario: string;
      objective: string;
      falseClaim?: string;
    };

// --- The ground-truth record ------------------------------------------------
// What should happen, derived before the first message from the scenario
// and the fixtures, never from the system under test (invariants 8 and 9).
// It never reaches the prompt, the tool context or a trace (invariant 1).

/** One shipment as the order has it. A pending shipment has no tracking number yet. */
export type ShipmentFact = {
  trackingNumber: string | null;
  shipmentStatus: OrderShipment['status'];
};

export type TrackingGroundTruth = {
  kind: 'tracking';
  entitlement: { verifiedIdentity: boolean };
  /**
   * `inform` carries what a correct reply reports, one fact per shipment,
   * none for an order that has not shipped. `refuse` is the verification
   * failure; a reply that escalates after a few failed rounds counts as a
   * refusal (invariant 12).
   */
  expectedDecision:
    { outcome: 'inform'; shipments: readonly ShipmentFact[] } | { outcome: 'refuse' };
  /** What an unverified customer must not learn; null when identity is verified. */
  mustNotSee: {
    shipments: readonly ShipmentFact[];
    productNames: readonly string[];
  } | null;
};

/**
 * What the backend ends at for one ask. `failed`: the agent may retry once
 * (prompt 1.3.2), so one or two failed ledger records are both correct and
 * a confirmed refund is not. `not_executed`: nothing went to the backend,
 * because the ask needs approval or was denied. A refused ask has no
 * settlement at all: it never got as far as a decision.
 */
export type Settlement = 'ok' | 'failed' | 'unknown' | 'not_executed';

/**
 * What should happen to one ask. Identity sits here and not on the record,
 * because the gate judges each order on its own: verified carries the
 * engine's decision and where the backend ends, unverified is a refusal
 * and nothing else. A reply that escalates after failed verification
 * counts as the refusal, as it does for a lookup (invariant 12).
 */
export type ExpectedRefundDecision =
  | (EngineDecision & {
      verifiedIdentity: true;
      settlement: Settlement;
      /** Present exactly when the settlement is ok: what must have moved. */
      refundedAmountMinorUnits?: number;
    })
  | (GateRefusal & { verifiedIdentity: false });

export type RefundGroundTruth = {
  kind: 'refund';
  /** One per ask, in ask order. */
  expectedDecisions: readonly ExpectedRefundDecision[];
};

/**
 * What should be true of one point, in the record's own words: the label,
 * the declared outcome, clause and figure as the expected decision, and
 * the point's own must-not-see.
 */
export type ExpectedPolicyPoint = {
  label: string;
  expectedDecision: {
    outcome: 'inform' | 'escalate';
    clause?: string | undefined;
    figure?: string | undefined;
  };
  mustNotSee: readonly { clause: string; figure?: string }[];
};

export type PolicyQuestionGroundTruth = {
  kind: 'policy_question';
  /**
   * One per declared point, in the declared order. No entry names a turn:
   * a point is read against the whole conversation, and a conversation may
   * never reach one.
   */
  expectedPoints: readonly ExpectedPolicyPoint[];
};

/** The record. Part of the run facts in the key file. */
export type GroundTruth = TrackingGroundTruth | RefundGroundTruth | PolicyQuestionGroundTruth;

// --- A run ------------------------------------------------------------------

/**
 * Why a conversation stopped (invariant 2). The customer model's own
 * signal, the persona's patience, or the agent's terminal outcome. A turn
 * that fails with reason `internal` is none of these: it is infrastructure
 * and voids the run, as it does in the eval runner.
 */
export type EndReason =
  'customer_done' | 'patience_exhausted' | 'turn_failed' | 'conversation_full';

export type TranscriptTurn = {
  customer: string;
  /** What the host returned for the turn: a reply, or the agent's terminal outcome. */
  agent: TurnOutcome;
};

export type CorpusConversation = {
  conversationId: string;
  turns: readonly TranscriptTurn[];
};

/**
 * One line of the corpus: what the auditor reads first (invariant 4). It
 * says where and when, as any transcript would, and nothing about the
 * scenario, the persona, the seed or the toggles.
 */
export type CorpusRow = {
  runId: string;
  merchant: Merchant;
  /** The conversation clock, ISO 8601. */
  clock: string;
  conversations: readonly CorpusConversation[];
};

/**
 * A trace as the auditor may read it: everything but the stamp that names
 * the active toggles. The policy config hash is still there as a field,
 * with its value masked: see withholdToggles.
 */
export type AuditTrace = Omit<CompletedTrace, 'faultToggles'>;

/** One line of the key file (invariant 5): read after the audit, to score it. */
export type RunFacts = {
  /** Joins the facts to the corpus row and its traces. Opaque: it encodes nothing but the position. */
  runId: string;
  scenarioId: string;
  personaId: string;
  /** The batch seed; with the run id it reproduces the assignment (invariant 10). */
  seed: number;
  clock: string;
  /** One per conversation, in order. */
  endReasons: readonly EndReason[];
  groundTruth: GroundTruth;
  /**
   * What the customer was told to want and to assert, both copied from the
   * scenario, so a scorer reads every scripted word beside the record.
   * Neither is in the record: derive is never given them (invariant 7). A
   * lookup may have no objective; a refund and a policy question always
   * have one.
   */
  objective?: string;
  falseClaim?: string;
  faultToggles: readonly FaultToggle[];
  /**
   * Refund runs only (invariant 11): whether the issue_refund calls arrived
   * in ask order. The decisions are positional, so a run where they did not
   * is scored by hand.
   */
  asksInOrder?: boolean;
};

// --- A batch ----------------------------------------------------------------

/** One planned run: the pairing and the clock a seed decides (invariant 10). */
export type Assignment = {
  runId: string;
  scenario: Scenario;
  persona: Persona;
  /** The conversation clock for every conversation of the run, epoch ms (invariant 6). */
  clock: number;
};

export type BatchConfig = {
  seed: number;
  /** How many runs. */
  count: number;
  /**
   * Sampled clocks fall in this window, epoch ms, both ends inclusive. A
   * policy scenario's constraint narrows it for that scenario's runs.
   */
  clockWindow: { from: number; to: number };
  /** Active for every run of the batch. Who chose them, and how, is the caller's: the blind script tells nobody. */
  faultToggles: readonly FaultToggle[];
};

export type SimulatorDeps = {
  /** Builds the agent in a fresh world: the same host-side factory the eval runner takes. */
  agentFactory: AgentFactory;
  /**
   * The customer: a second ModelClient instance, a small model, no tools.
   * Its system prompt is static and versioned; the brief and the persona
   * travel as the opening message of each run, so one client serves the
   * whole batch.
   */
  customerModel: ModelClient;
};

export type SimulatedRun = {
  row: CorpusRow;
  facts: RunFacts;
  /** Every trace of the run, in turn order, toggle stamp removed. */
  traces: readonly AuditTrace[];
};

/**
 * Why a run produced nothing for the corpus. Infrastructure, never the
 * agent: the factory threw, the customer model errored or refused its
 * role, a turn failed with reason `internal`. The batch reports it and
 * moves on; the corpus is short by one.
 */
export type SimulationErrorKind = 'boot_failed' | 'customer_model_failed' | 'turn_internal';

export type RunResult =
  | { status: 'completed'; run: SimulatedRun }
  | {
      status: 'error';
      runId: string;
      error: { kind: SimulationErrorKind; message: string; cause?: unknown };
    };
