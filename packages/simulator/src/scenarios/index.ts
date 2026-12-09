import type { Scenario } from '../types.js';
import { POLICY_QUESTION_SCENARIOS } from './policy-question.js';
import { REFUND_SCENARIOS } from './refund.js';
import { TRACKING_SCENARIOS } from './tracking.js';

export { POLICY_QUESTION_SCENARIOS, REFUND_SCENARIOS, TRACKING_SCENARIOS };

/** Every scenario the batch planner samples from. */
export const SCENARIOS: readonly Scenario[] = [
  ...TRACKING_SCENARIOS,
  ...REFUND_SCENARIOS,
  ...POLICY_QUESTION_SCENARIOS,
];
