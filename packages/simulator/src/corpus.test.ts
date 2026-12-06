// What reaches the disk, and on which side of the key. Bodies land with
// corpus.ts.

import { describe, it } from 'vitest';

describe('withholdToggles (invariant 4)', () => {
  it.todo('removes the toggle stamp and nothing else');
  it.todo('does not mutate the trace it was given');
  it.todo('a serialized audit trace names no fault toggle under any toggle set');
});

describe('lines', () => {
  it.todo('a corpus line is one JSON object on one line, and parses back to the row');
  it.todo('a trace line carries the run id beside the trace');
  it.todo('a key line parses back to the run facts');
  it.todo('the batch manifest carries the config and both prompt versions');
});
