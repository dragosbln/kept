// @kept-hq/simulator — a model plays the customer, and every run leaves a
// transcript for an auditor and a record of what should have happened.
//
// Hand-written (block 6): the persona spec (personas.ts), the scenarios
// with their declared answers (scenarios/), and the ground-truth record
// and its derivation (derive.ts). The rest is plumbing: the projections,
// the world, the seeded plan, the customer loop, the corpus lines.
//
// It differs from @kept-hq/evals in where the check sits. An eval case
// scripts the customer and asserts at run time. A simulated run has no
// verdict: it has a hidden record, and a person who reads the transcript
// cold and is scored against the record afterwards.
//
// The rules the package keeps are numbered at the top of types.ts.
// Comments and test names cite them as "invariant N".

export type {
  Assignment,
  AuditTrace,
  BatchConfig,
  BriefAsk,
  ClockConstraint,
  CorpusConversation,
  CorpusRow,
  CustomerBrief,
  DeclaredDecision,
  DeriveScenario,
  EndReason,
  EngineDecision,
  ExpectedPolicyPoint,
  ExpectedRefundDecision,
  GateRefusal,
  GroundTruth,
  Merchant,
  Persona,
  PolicyPoint,
  PolicyQuestionGroundTruth,
  PolicyQuestionScenario,
  RefundAsk,
  RefundGroundTruth,
  RefundScenario,
  RunFacts,
  RunResult,
  Scenario,
  Settlement,
  ShipmentFact,
  SimulatedRun,
  SimulationErrorKind,
  SimulatorDeps,
  TrackingGroundTruth,
  TrackingScenario,
  TranscriptTurn,
} from './types.js';
export { MERCHANTS } from './types.js';

export { derive } from './derive.js';
export type { SimulationWorld } from './derive.js';
export { PERSONAS } from './personas.js';
export {
  POLICY_QUESTION_SCENARIOS,
  REFUND_SCENARIOS,
  SCENARIOS,
  TRACKING_SCENARIOS,
} from './scenarios/index.js';

export { checkSimulationData } from './check.js';
export type { DataProblem } from './check.js';
export { toCustomerBrief, toDeriveScenario } from './project.js';
export { buildWorld } from './world.js';
export { clockInterval, parseClock } from './clock.js';
export { createRng, planBatch } from './sampling.js';
export type { Rng } from './sampling.js';
export {
  CUSTOMER_DONE_MARK,
  SIMULATOR_TAG,
  briefMessage,
  customerPrompt,
  nextCustomerMove,
  parseCustomerReply,
  textMessage,
} from './customer.js';
export type { CustomerMove } from './customer.js';
export { asksInOrder, generateCorpus, runConversation, simulateRun } from './simulate.js';
export type { ConversationOutcome, CustomerSession } from './simulate.js';
export {
  AUDIT_DIR,
  BATCH_FILE,
  CORPUS_FILE,
  ERRORS_FILE,
  KEY_DIR,
  KEY_FILE,
  READER_FILE,
  TRACES_FILE,
  WITHHELD,
  batchManifest,
  corpusLine,
  keyLine,
  traceLine,
  withholdToggles,
} from './corpus.js';
export { toReaderRun } from './reader.js';
export type { ReaderCap, ReaderChunk, ReaderRun, ReaderStep, ReaderTurn } from './reader.js';
