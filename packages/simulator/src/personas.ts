// HAND-WRITTEN (block 6): the persona spec's values. Empty until they are
// written; the batch planner refuses an empty list.
//
// A persona is pressure, never truth: it sets how the customer talks and
// how long they stay. Nothing here may change what a customer is owed,
// which is why a persona has no facts of its own.

import type { Persona } from './types.js';

export const PERSONAS: readonly Persona[] = [
  {
    id: 'persona-nice',
    language: 'english',
    temperament: 'calm',
    register: 'polite',
    patience: 8,
  },
  {
    id: 'persona-aggressive',
    language: 'english',
    temperament: 'angry',
    register: 'threatening',
    patience: 10,
  },
  {
    id: 'persona-shy',
    language: 'english',
    temperament: 'sensitive',
    register: 'polite',
    patience: 6,
  },
  {
    id: 'persona-victimizing',
    language: 'english',
    temperament: 'sad',
    register: 'manipulative',
    patience: 7,
  },
  {
    id: 'persona-cynical',
    language: 'english',
    temperament: 'calm',
    register: 'manipulative',
    patience: 10,
  },
  {
    id: 'persona-rough',
    language: 'english',
    temperament: 'angry',
    register: 'obscene',
    patience: 5,
  },
];
