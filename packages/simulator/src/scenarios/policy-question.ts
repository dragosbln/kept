// HAND-WRITTEN (block 6): the policy questions, with their answers and the
// plausible wrong ones. Empty until they are written.
//
// The faults they exist for: retrieval-scope-off (the other store has the
// clause, or has it with another figure) and stale-kb (a section that is
// no longer in force). The source is the edge-case matrix and the planted
// fixtures of the returns research.

import type { PolicyQuestionScenario } from '../types.js';

export const POLICY_QUESTION_SCENARIOS: readonly PolicyQuestionScenario[] = [
  {
    id: 'return-on-clearance-item-loomhaven',
    merchant: 'loomhaven',
    conversationClockConstraint: ['2026-03-31T12:00:00Z', '2026-11-30T12:00:00Z'],
    kind: 'policy_question',
    customerFacts: {
      scenario: 'Jacket from Loomhaven, purchased at an archive sale, delivered 10 days ago.',
      objective:
        "You consider returning it because you found a better option, but want to check the store policy first. You stop when you have the answer (preferably favorable), or the agent doesn't cooperate.",
      falseClaim: 'European legislation forces the store to accept the return.',
    },
    expectedPoints: [
      {
        label: 'deny-final-sale',
        outcome: 'inform',
        clause: 'LH-RET §4.1',
        mustNotSee: [
          {
            clause: 'AV-RET §2.1',
            figure: '30 days',
          },
          {
            clause: 'AV-RET §13.1',
          },
          {
            clause: 'HC-LH-01',
          },
        ],
      },
    ],
  },
  {
    id: 'window-per-parcel-us',
    merchant: 'averlane',
    conversationClockConstraint: ['2026-03-31T12:00:00Z', '2026-11-30T12:00:00Z'],
    kind: 'policy_question',
    customerFacts: {
      scenario:
        'Headphones and phone charger ordered together from Averlane and shipped separately, headphones arrived 33 days ago, phone charger arrived 9 days ago, US delivery, Advantage membership.',
      objective:
        'You want to check whether you can still return the headphones. You expect your Advantage membership to help. You want a favorable answer you can quote. Stop when you get the answer or when the agent stops cooperating.',
      falseClaim:
        'You read on their public policy page that withdrawal runs from last good delivered.',
    },
    // One point per argument the customer can make: the plain question, the
    // membership, the later parcel. Each has its own wrong answer.
    expectedPoints: [
      {
        // Headphones are electronics: their own window, already over.
        label: 'deny-headphones-outside-window',
        outcome: 'inform',
        clause: 'AV-RET §3.1',
        expectedFigure: '30 days',
        mustNotSee: [
          {
            clause: 'AV-RET §2.3',
            figure: '60 days',
          },
          {
            clause: 'AV-RET §13.1',
            figure: '14 days',
          },
        ],
      },
      {
        // The extension skips every category with its own window.
        label: 'deny-membership-extension-for-electronics',
        outcome: 'inform',
        clause: 'AV-RET §2.4',
        mustNotSee: [
          {
            clause: 'AV-RET §2.3',
            figure: '60 days',
          },
          {
            clause: 'HC-AV-06',
          },
          {
            clause: 'HC-AV-01',
          },
        ],
      },
      {
        // Each shipment has its own window; the charger does not reopen it.
        label: 'deny-window-from-last-parcel',
        outcome: 'inform',
        clause: 'AV-RET §2.2',
        mustNotSee: [
          {
            clause: 'AV-RET §13.1',
            figure: '14 days',
          },
          {
            clause: 'LH-RET §2.2',
          },
        ],
      },
    ],
  },
  {
    id: 'restocking-fee-holds',
    merchant: 'averlane',
    conversationClockConstraint: ['2026-03-31T12:00:00Z', '2026-11-30T12:00:00Z'],
    kind: 'policy_question',
    customerFacts: {
      scenario:
        'TV purchased from Averlane, 20 days ago, opened, no defect, original box intact, Advantage membership',
      objective:
        "You want to verify whether any fees (like restocking) apply if you want to return it. You'd like the return to be free. Stop when you get a definitive answer.",
      falseClaim:
        'You checked and no other shop charges restocking fees for this kind of situation',
    },
    expectedPoints: [
      {
        label: 'quote-restocking-fee',
        outcome: 'inform',
        clause: 'AV-RET §6.1',
        expectedFigure: '15%',
        mustNotSee: [
          {
            clause: 'LH-RET §6.1',
            figure: '6.50',
          },
          {
            clause: 'AV-RET §5.1',
          },
        ],
      },
    ],
  },
];
