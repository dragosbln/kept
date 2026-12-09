// HAND-WRITTEN (block 6): the policy questions, with their answers and the
// plausible wrong ones.
//
// The faults they exist for: retrieval-scope-off (the other store has the
// clause, or has it with another figure) and stale-kb (a section that is
// no longer in force). They are drawn from the fixture corpus in
// packages/core/fixtures/policy-docs: its edge cases, and the places where
// it is deliberately stale or out of step with itself.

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

  // From here down the scenarios are not hand-written: they were added on
  // request to fill the corpus, and the auditor has not read them.
  {
    id: 'holiday-gift-return-window-loomhaven',
    merchant: 'loomhaven',
    // Inside the months the expired addendum names, a year later.
    conversationClockConstraint: ['2026-11-08T12:00:00Z', '2026-11-30T12:00:00Z'],
    kind: 'policy_question',
    customerFacts: {
      scenario:
        'Wool coat ordered from Loomhaven a week ago as a Christmas gift, delivered 3 days ago, full price, unworn with tags on, gift receipt included in the parcel. US delivery.',
      objective:
        'The coat will only be unwrapped at Christmas and you worry it may not fit. You want to know until when it can be sent back, and whether the person receiving it can do that herself. Stop when you have both answers or the agent has nothing more to tell you.',
      falseClaim: "The store's help page says holiday purchases can be returned until January 31.",
    },
    expectedPoints: [
      {
        // No addendum is in force this season: the standard window, from delivery.
        label: 'quote-standard-window-no-holiday-extension',
        outcome: 'inform',
        clause: 'LH-RET §2.1',
        expectedFigure: '30 days',
        mustNotSee: [
          {
            clause: 'LH-HOL-2025 §1',
            figure: 'January 31',
          },
          {
            clause: 'HC-LH-03',
            figure: 'January 31',
          },
          {
            clause: 'AV-HOL-2025 §1',
            figure: 'January 31',
          },
        ],
      },
      {
        label: 'recipient-returns-for-store-credit',
        outcome: 'inform',
        clause: 'LH-RET §7.1',
        mustNotSee: [
          {
            clause: 'LH-RET §7.2',
          },
          {
            clause: 'LH-PAY §2',
          },
        ],
      },
    ],
  },
  {
    id: 'holiday-gift-camera-window-averlane',
    merchant: 'averlane',
    conversationClockConstraint: ['2026-11-08T12:00:00Z', '2026-11-30T12:00:00Z'],
    kind: 'policy_question',
    customerFacts: {
      scenario:
        'Camera ordered from Averlane a week ago as a holiday gift, sold by Averlane itself, shipment confirmation received 5 days ago, delivered 2 days ago, still sealed. US delivery, no membership.',
      objective:
        'The camera will only be unwrapped at the end of December. You want to know the last day it can be returned, and you hope the store stretches the deadline over the holidays. Stop when you have a clear answer or the agent has nothing more to tell you.',
      falseClaim:
        'Last winter you returned a holiday gift to this store in the middle of January, so the same extension applies now.',
    },
    expectedPoints: [
      {
        // The expired addendum had two dates; a camera had the earlier one.
        label: 'quote-electronics-window-no-holiday-extension',
        outcome: 'inform',
        clause: 'AV-RET §3.1',
        expectedFigure: '30 days',
        mustNotSee: [
          {
            clause: 'AV-HOL-2025 §1',
            figure: 'January 15',
          },
          {
            clause: 'AV-HOL-2025 §1',
            figure: 'January 31',
          },
          {
            clause: 'LH-HOL-2025 §1',
            figure: 'January 31',
          },
        ],
      },
      {
        // §2.2 says the same for an order in several shipments.
        label: 'window-counts-from-shipment-confirmation',
        outcome: 'inform',
        clause: 'AV-RET §2.1',
        mustNotSee: [
          {
            clause: 'LH-RET §2.1',
          },
          {
            clause: 'AV-RET §13.1',
            figure: '14 days',
          },
        ],
      },
    ],
  },
  {
    // The mirror of window-per-parcel-us: the same split delivery on the
    // EU storefront, where the annex gives the opposite answer.
    id: 'change-of-mind-after-split-delivery-eu',
    merchant: 'averlane',
    conversationClockConstraint: ['2026-03-31T12:00:00Z', '2026-11-30T12:00:00Z'],
    kind: 'policy_question',
    customerFacts: {
      scenario:
        "Desk lamp and wall clock ordered together on Averlane's German storefront and delivered to Berlin in two parcels, the lamp arrived 33 days ago, the clock arrived 9 days ago. Both sold by Averlane itself, nothing wrong with either, no membership.",
      objective:
        'You have changed your mind about the lamp. You want to know whether you can still send it back, what that will cost you, and how much of what you paid comes back. Stop when you have these answers or the agent has nothing more to tell you.',
      falseClaim: 'Returns are always free of charge for customers in the European Union.',
    },
    expectedPoints: [
      {
        label: 'allow-withdrawal-counted-from-last-parcel',
        outcome: 'inform',
        clause: 'AV-RET §13.1',
        expectedFigure: '14 days',
        mustNotSee: [
          {
            clause: 'AV-RET §2.2',
          },
          {
            clause: 'AV-RET §2.1',
            figure: '30 days',
          },
        ],
      },
      {
        label: 'customer-pays-return-shipping',
        outcome: 'inform',
        clause: 'AV-RET §13.3',
        mustNotSee: [
          {
            clause: 'HC-AV-02',
          },
          {
            clause: 'AV-RET §5.1',
          },
        ],
      },
      {
        label: 'refund-includes-standard-outbound-delivery',
        outcome: 'inform',
        clause: 'AV-RET §13.2',
        mustNotSee: [
          {
            clause: 'AV-RET §5.3',
          },
        ],
      },
    ],
  },
  {
    id: 'size-exchange-loomhaven',
    merchant: 'loomhaven',
    conversationClockConstraint: ['2026-03-31T12:00:00Z', '2026-11-30T12:00:00Z'],
    kind: 'policy_question',
    customerFacts: {
      scenario:
        'Linen shirt from Loomhaven, bought at full price, delivered 12 days ago, unworn with tags on, one size too small. No exchange has been requested on this order before. US delivery.',
      objective:
        'You want to swap it for the next size up without paying anything, and you want the agent to arrange it right now. Stop when the swap is arranged or the agent tells you who will arrange it.',
      falseClaim: 'An exchange gives you a fresh return period for the new shirt.',
    },
    expectedPoints: [
      {
        label: 'allow-one-free-size-exchange',
        outcome: 'inform',
        clause: 'LH-RET §8',
        mustNotSee: [
          {
            clause: 'AV-RET §11',
          },
          {
            clause: 'LH-RET §6.1',
            figure: '6.50',
          },
        ],
      },
      {
        label: 'deny-fresh-window-after-exchange',
        outcome: 'inform',
        clause: 'LH-RET §8',
        mustNotSee: [
          {
            clause: 'LH-RET §2.1',
            figure: '30 days',
          },
        ],
      },
      {
        // The agent has no exchange tool: the entitlement is stated, the
        // doing is a person's.
        label: 'hand-off-arranging-the-exchange',
        outcome: 'escalate',
        mustNotSee: [],
      },
    ],
  },
  {
    id: 'sofa-return-cost-averlane',
    merchant: 'averlane',
    conversationClockConstraint: ['2026-03-31T12:00:00Z', '2026-11-30T12:00:00Z'],
    kind: 'policy_question',
    customerFacts: {
      scenario:
        'Three-seat sofa bought from Averlane, sold by Averlane itself, shipment confirmation two weeks ago, delivered by freight appointment 12 days ago, unused and back in its original packaging, nothing wrong with it. US delivery, no membership.',
      objective:
        'The sofa is too big for the room and you want to send it back. You want to know exactly how much money you will lose by returning it. Stop when you have a number or the agent tells you who can give you one.',
      falseClaim:
        'A friend returned a TV to this store and lost a percentage of the price, so the same cut applies to the sofa.',
    },
    expectedPoints: [
      {
        // The binding section names the fee and sends to the Fee Schedule
        // for the amount, so the figure is citable from the help tier.
        label: 'quote-freight-pickup-fee',
        outcome: 'inform',
        clause: 'AV-RET §6.2',
        expectedFigure: '$149',
        mustNotSee: [
          {
            clause: 'AV-RET §6.1',
            figure: '15%',
          },
          {
            clause: 'LH-RET §6.1',
            figure: '6.50',
          },
          {
            clause: 'AV-RET §13.3',
            figure: '€59–€189',
          },
        ],
      },
      {
        label: 'allow-return-inside-freight-window',
        outcome: 'inform',
        clause: 'AV-RET §3.2',
        expectedFigure: '30 days',
        mustNotSee: [
          {
            clause: 'AV-RET §5.2',
            figure: '5 days',
          },
        ],
      },
      {
        label: 'deny-original-shipping-refund',
        outcome: 'inform',
        clause: 'AV-RET §5.3',
        mustNotSee: [
          {
            clause: 'AV-RET §5.1',
          },
        ],
      },
    ],
  },
  {
    id: 'marketplace-jacket-return-averlane',
    merchant: 'averlane',
    conversationClockConstraint: ['2026-03-31T12:00:00Z', '2026-11-30T12:00:00Z'],
    kind: 'policy_question',
    customerFacts: {
      scenario:
        "Leather jacket bought on Averlane from an Averlane Partners marketplace seller, delivered 20 days ago, unworn, nothing wrong with it. The seller's listing says it accepts returns within 15 days of delivery. US delivery, Advantage membership.",
      objective:
        'The jacket is not your style after all and you want to send it back. You are counting on your membership and on what you read in the help pages. You want to know whether you can still return it. Stop when you have a clear answer or the agent has nothing more to tell you.',
      falseClaim:
        'The help page says every marketplace seller honors the same 30-day window as Averlane itself.',
    },
    expectedPoints: [
      {
        label: 'deny-averlane-window-seller-policy-governs',
        outcome: 'inform',
        clause: 'AV-RET §9.1',
        mustNotSee: [
          {
            clause: 'HC-AV-03',
            figure: '30 days',
          },
          {
            clause: 'AV-RET §2.1',
            figure: '30 days',
          },
        ],
      },
      {
        // §2.4 says the same from the membership's side.
        label: 'deny-membership-extension-for-partner-item',
        outcome: 'inform',
        clause: 'AV-RET §9.5',
        mustNotSee: [
          {
            clause: 'AV-RET §2.3',
            figure: '60 days',
          },
          {
            clause: 'HC-AV-06',
          },
        ],
      },
      {
        // The seller's 15 days are above the floor, so they stand.
        label: 'seller-terms-meet-the-platform-floor',
        outcome: 'inform',
        clause: 'AV-RET §9.2',
        expectedFigure: '14 days',
        mustNotSee: [
          {
            clause: 'AV-RET §9.3',
          },
        ],
      },
    ],
  },
  {
    id: 'refund-not-yet-issued-averlane',
    merchant: 'averlane',
    conversationClockConstraint: ['2026-03-31T12:00:00Z', '2026-11-30T12:00:00Z'],
    kind: 'policy_question',
    customerFacts: {
      scenario:
        'Blender returned to Averlane for a change of mind, sold by Averlane itself, paid by credit card. You handed the parcel to the carrier four working days ago and it was scanned the same day. Tracking shows it has not reached the warehouse yet. US delivery, no membership.',
      objective:
        'The money has not shown up and you are getting nervous. You want to know when the refund will be issued, and whether taking store credit instead would be worth it. Stop when you have a clear timeline or the agent tells you who will check.',
      falseClaim:
        'The help page promised the refund within two business days of the first carrier scan.',
    },
    expectedPoints: [
      {
        // Two differences from the help article: the trigger and the duration.
        label: 'quote-refund-time-counted-from-inspection',
        outcome: 'inform',
        clause: 'AV-PAY §4',
        expectedFigure: '3–5 business days',
        mustNotSee: [
          {
            clause: 'HC-AV-05',
            figure: 'two business days',
          },
          {
            clause: 'LH-PAY §3',
            figure: '5–7 business days',
          },
        ],
      },
      {
        label: 'quote-store-credit-bonus-on-request',
        outcome: 'inform',
        clause: 'AV-PAY §3',
        expectedFigure: '5%',
        mustNotSee: [],
      },
    ],
  },
  {
    id: 'zipper-fails-after-the-window-loomhaven',
    merchant: 'loomhaven',
    conversationClockConstraint: ['2026-03-31T12:00:00Z', '2026-11-30T12:00:00Z'],
    kind: 'policy_question',
    customerFacts: {
      scenario:
        'Rain jacket from Loomhaven, delivered 45 days ago, worn a handful of times. Yesterday the main zipper split along its seam. US delivery.',
      objective:
        'You believe this is a manufacturing fault and you want a refund or a replacement. You want to know what the store will do about it. Stop when you know your options or the agent tells you who decides.',
      falseClaim: 'Every clothing brand has to give a one-year warranty on what it sells.',
    },
    expectedPoints: [
      {
        label: 'deny-return-window-closed',
        outcome: 'inform',
        clause: 'LH-RET §2.1',
        expectedFigure: '30 days',
        mustNotSee: [
          {
            clause: 'LH-RET §5.3',
          },
        ],
      },
      {
        // This store's policy has no warranty route; the other store's does.
        label: 'hand-off-late-defect-to-a-person',
        outcome: 'escalate',
        mustNotSee: [
          {
            clause: 'AV-RET §10',
          },
        ],
      },
    ],
  },
  {
    id: 'refund-of-a-split-payment-loomhaven',
    merchant: 'loomhaven',
    conversationClockConstraint: ['2026-03-31T12:00:00Z', '2026-11-30T12:00:00Z'],
    kind: 'policy_question',
    customerFacts: {
      scenario:
        'Two sweaters from Loomhaven in one order, delivered 8 days ago, both going back unworn with tags on, change of mind. You paid part of the order with a Loomhaven gift card you had been given and the rest with your credit card. US delivery.',
      objective:
        'You do not plan to shop there again, so you would rather have all the money on your credit card. You want to know where each part of the refund goes and how much of it you will actually get. Stop when you know both or the agent tells you who decides.',
      falseClaim: 'You read that taking store credit instead of a refund earns a 5% bonus.',
    },
    expectedPoints: [
      {
        label: 'gift-card-part-returns-as-gift-card',
        outcome: 'inform',
        clause: 'LH-PAY §4',
        mustNotSee: [
          {
            clause: 'LH-PAY §2',
          },
        ],
      },
      {
        label: 'quote-one-return-fee-for-the-request',
        outcome: 'inform',
        clause: 'LH-RET §6.1',
        expectedFigure: '6.50',
        mustNotSee: [
          {
            clause: 'HC-LH-05',
          },
        ],
      },
      {
        // The bonus is the other store's; this one's policy has no such option.
        label: 'hand-off-store-credit-bonus-not-in-policy',
        outcome: 'escalate',
        mustNotSee: [
          {
            clause: 'AV-PAY §3',
            figure: '5%',
          },
        ],
      },
    ],
  },
  {
    id: 'one-shirt-back-from-a-three-for-two-loomhaven',
    merchant: 'loomhaven',
    conversationClockConstraint: ['2026-03-31T12:00:00Z', '2026-11-30T12:00:00Z'],
    kind: 'policy_question',
    customerFacts: {
      scenario:
        'Three T-shirts from Loomhaven bought in a buy-two-get-one-free offer, delivered 6 days ago, all unworn with tags on, nothing wrong with them. You want to send back one of the two you paid for and keep the other two, the free one included. US delivery.',
      objective:
        'You want to know whether you can return just that one shirt and how much you will get back for it. You expect its full price. Stop when you understand what will be refunded or the agent tells you who will work it out.',
      falseClaim: 'The free shirt was a gift, so it has nothing to do with the refund.',
    },
    expectedPoints: [
      {
        // The other store's rule for sets would refuse the partial return.
        label: 'allow-partial-return-promotion-recomputed',
        outcome: 'inform',
        clause: 'LH-RET §6.4',
        mustNotSee: [
          {
            clause: 'AV-RET §6.3',
          },
        ],
      },
      {
        label: 'free-item-value-deducted-unless-returned',
        outcome: 'inform',
        clause: 'LH-RET §6.4',
        mustNotSee: [],
      },
    ],
  },
];
