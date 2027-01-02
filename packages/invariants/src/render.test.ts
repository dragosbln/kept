// renderMarkdown (spec 0001, "The markdown view"), written from the spec
// before any implementation exists.
//
// Every case is a walkthrough and the whole text expected for it: the
// spec's example first, then one case per rule under it, in its order.

import { describe, expect, it } from 'vitest';
import { renderMarkdown, type Walkthrough } from './index.js';

/** With both, every reference is linked to the commit. */
const LINKED = { repo: 'owner/name', head: 'abc123' };

/** An expected output from its lines. It ends with one line break. */
function page(...lines: string[]): string {
  return `${lines.join('\n')}\n`;
}

describe('renderMarkdown: the example in the spec', () => {
  it('renders the touched row, its references linked to the commit, then the unlisted files', () => {
    const walkthrough: Walkthrough = {
      rows: [
        {
          id: 'OR-2',
          invariant: "A case's verdict comes from all of its runs.",
          touched: true,
          implementationTouched: true,
          validationTouched: false,
          needsReview: true,
          implemented: [
            {
              ref: 'packages/evals/src/run/runner.ts#verdictFor',
              file: 'packages/evals/src/run/runner.ts',
              line: 296,
              state: 'changed-at-or-below',
            },
          ],
          validated: [
            {
              ref: 'packages/evals/src/run/runner.test.ts#verdictFor (the stability rule)',
              label: 'unit',
              file: 'packages/evals/src/run/runner.test.ts',
              line: 733,
              state: 'unchanged',
            },
          ],
        },
      ],
      unlisted: ['packages/evals/src/report/reporter.ts'],
      problems: [],
    };
    expect(renderMarkdown(walkthrough, LINKED)).toBe(
      page(
        '## Invariants touched',
        '',
        '### OR-2',
        '',
        "A case's verdict comes from all of its runs.",
        '',
        '- implemented: [`packages/evals/src/run/runner.ts#verdictFor`](https://github.com/owner/name/blob/abc123/packages/evals/src/run/runner.ts#L296): changed at or below the definition',
        '- validated, unit: [`packages/evals/src/run/runner.test.ts#verdictFor (the stability rule)`](https://github.com/owner/name/blob/abc123/packages/evals/src/run/runner.test.ts#L733): unchanged',
        '- validated, review: a person reads every change to the implementing code',
        '',
        '## Changed files with no listed invariant',
        '',
        '- `packages/evals/src/report/reporter.ts`',
      ),
    );
  });
});

describe('renderMarkdown: only the touched rows', () => {
  it('leaves out a row that is not touched', () => {
    const walkthrough: Walkthrough = {
      rows: [
        {
          id: 'OR-1',
          invariant: 'A rule the diff leaves alone.',
          touched: false,
          implementationTouched: false,
          validationTouched: false,
          needsReview: true,
          implemented: [
            { ref: 'src/a.ts#alpha', file: 'src/a.ts', line: 5, state: 'changed-above' },
          ],
          validated: [],
        },
        {
          id: 'OR-2',
          invariant: 'A rule the diff touches.',
          touched: true,
          implementationTouched: true,
          validationTouched: false,
          needsReview: false,
          implemented: [
            { ref: 'src/b.ts#beta', file: 'src/b.ts', line: 12, state: 'changed-at-or-below' },
          ],
          validated: [
            {
              ref: 'src/b.test.ts#beta holds',
              label: 'unit',
              file: 'src/b.test.ts',
              line: 8,
              state: 'unchanged',
            },
          ],
        },
      ],
      unlisted: [],
      problems: [],
    };
    expect(renderMarkdown(walkthrough, LINKED)).toBe(
      page(
        '## Invariants touched',
        '',
        '### OR-2',
        '',
        'A rule the diff touches.',
        '',
        '- implemented: [`src/b.ts#beta`](https://github.com/owner/name/blob/abc123/src/b.ts#L12): changed at or below the definition',
        '- validated, unit: [`src/b.test.ts#beta holds`](https://github.com/owner/name/blob/abc123/src/b.test.ts#L8): unchanged',
        '',
        '## Changed files with no listed invariant',
        '',
        'None.',
      ),
    );
  });

  it('keeps the touched rows in the order of the walkthrough', () => {
    const walkthrough: Walkthrough = {
      rows: [
        {
          id: 'OR-9',
          invariant: 'The first touched rule.',
          touched: true,
          implementationTouched: true,
          validationTouched: false,
          needsReview: true,
          implemented: [{ ref: 'scripts/check.mjs', file: 'scripts/check.mjs', state: 'changed' }],
          validated: [],
        },
        {
          id: 'OR-2',
          invariant: 'A rule the diff leaves alone.',
          touched: false,
          implementationTouched: false,
          validationTouched: false,
          needsReview: true,
          implemented: [{ ref: 'src/a.ts#alpha', file: 'src/a.ts', line: 5, state: 'unchanged' }],
          validated: [],
        },
        {
          id: 'OR-5',
          invariant: 'The second touched rule.',
          touched: true,
          implementationTouched: true,
          validationTouched: false,
          needsReview: true,
          implemented: [
            { ref: 'src/b.ts#beta', file: 'src/b.ts', line: 12, state: 'changed-at-or-below' },
          ],
          validated: [],
        },
      ],
      unlisted: [],
      problems: [],
    };
    // The spec's example has one row and does not show what separates two,
    // so only the headings are compared here.
    const headings = renderMarkdown(walkthrough, LINKED)
      .split('\n')
      .filter((line) => line.startsWith('### '));
    expect(headings).toEqual(['### OR-9', '### OR-5']);
  });
});

describe('renderMarkdown: a touched row', () => {
  it('the invariant text is one paragraph: line breaks become spaces', () => {
    const walkthrough: Walkthrough = {
      rows: [
        {
          id: 'OR-2',
          invariant:
            'A case passes only if every run passed,\nfails only if every run failed,\nand is flaky if they disagree.',
          touched: true,
          implementationTouched: true,
          validationTouched: false,
          needsReview: true,
          implemented: [{ ref: 'scripts/check.mjs', file: 'scripts/check.mjs', state: 'changed' }],
          validated: [],
        },
      ],
      unlisted: [],
      problems: [],
    };
    expect(renderMarkdown(walkthrough, LINKED)).toBe(
      page(
        '## Invariants touched',
        '',
        '### OR-2',
        '',
        'A case passes only if every run passed, fails only if every run failed, and is flaky if they disagree.',
        '',
        '- implemented: [`scripts/check.mjs`](https://github.com/owner/name/blob/abc123/scripts/check.mjs): changed',
        '- validated, review: a person reads every change to the implementing code',
        '',
        '## Changed files with no listed invariant',
        '',
        'None.',
      ),
    );
  });

  it('each state has its phrase, and a reference with no line links without `#L`', () => {
    const walkthrough: Walkthrough = {
      rows: [
        {
          id: 'OR-1',
          invariant: 'One reference in each state.',
          touched: true,
          implementationTouched: true,
          validationTouched: false,
          needsReview: false,
          implemented: [
            { ref: 'src/a.ts#alpha', file: 'src/a.ts', line: 5, state: 'unchanged' },
            { ref: 'src/b.ts#beta', file: 'src/b.ts', line: 12, state: 'changed-above' },
            { ref: 'src/c.ts#gamma', file: 'src/c.ts', line: 3, state: 'changed-at-or-below' },
            { ref: 'scripts/check.mjs', file: 'scripts/check.mjs', state: 'changed' },
            { ref: 'scripts/other.mjs', file: 'scripts/other.mjs', state: 'unchanged' },
          ],
          validated: [
            {
              ref: 'src/a.test.ts#alpha holds',
              label: 'unit',
              file: 'src/a.test.ts',
              line: 5,
              state: 'unchanged',
            },
          ],
        },
      ],
      unlisted: [],
      problems: [],
    };
    expect(renderMarkdown(walkthrough, LINKED)).toBe(
      page(
        '## Invariants touched',
        '',
        '### OR-1',
        '',
        'One reference in each state.',
        '',
        '- implemented: [`src/a.ts#alpha`](https://github.com/owner/name/blob/abc123/src/a.ts#L5): unchanged',
        '- implemented: [`src/b.ts#beta`](https://github.com/owner/name/blob/abc123/src/b.ts#L12): file changed above the definition',
        '- implemented: [`src/c.ts#gamma`](https://github.com/owner/name/blob/abc123/src/c.ts#L3): changed at or below the definition',
        '- implemented: [`scripts/check.mjs`](https://github.com/owner/name/blob/abc123/scripts/check.mjs): changed',
        '- implemented: [`scripts/other.mjs`](https://github.com/owner/name/blob/abc123/scripts/other.mjs): unchanged',
        '- validated, unit: [`src/a.test.ts#alpha holds`](https://github.com/owner/name/blob/abc123/src/a.test.ts#L5): unchanged',
        '',
        '## Changed files with no listed invariant',
        '',
        'None.',
      ),
    );
  });

  it('a validated reference is introduced by its label', () => {
    const walkthrough: Walkthrough = {
      rows: [
        {
          id: 'OR-1',
          invariant: 'One validated reference under each label.',
          touched: true,
          implementationTouched: false,
          validationTouched: true,
          needsReview: false,
          implemented: [{ ref: 'src/a.ts#alpha', file: 'src/a.ts', line: 5, state: 'unchanged' }],
          validated: [
            {
              ref: 'src/a.test.ts#alpha holds',
              label: 'unit',
              file: 'src/a.test.ts',
              line: 5,
              state: 'changed-at-or-below',
            },
            {
              ref: 'src/types.ts#Alpha',
              label: 'type',
              file: 'src/types.ts',
              line: 1,
              state: 'unchanged',
            },
            {
              ref: 'scripts/check.mjs',
              label: 'script',
              file: 'scripts/check.mjs',
              state: 'unchanged',
            },
            {
              ref: 'late-order#no-promise',
              label: 'eval',
              file: 'packages/evals/cases/late-order.yaml',
              line: 7,
              state: 'unchanged',
            },
          ],
        },
      ],
      unlisted: [],
      problems: [],
    };
    expect(renderMarkdown(walkthrough, LINKED)).toBe(
      page(
        '## Invariants touched',
        '',
        '### OR-1',
        '',
        'One validated reference under each label.',
        '',
        '- implemented: [`src/a.ts#alpha`](https://github.com/owner/name/blob/abc123/src/a.ts#L5): unchanged',
        '- validated, unit: [`src/a.test.ts#alpha holds`](https://github.com/owner/name/blob/abc123/src/a.test.ts#L5): changed at or below the definition',
        '- validated, type: [`src/types.ts#Alpha`](https://github.com/owner/name/blob/abc123/src/types.ts#L1): unchanged',
        '- validated, script: [`scripts/check.mjs`](https://github.com/owner/name/blob/abc123/scripts/check.mjs): unchanged',
        '- validated, eval: [`late-order#no-promise`](https://github.com/owner/name/blob/abc123/packages/evals/cases/late-order.yaml#L7): unchanged',
        '',
        '## Changed files with no listed invariant',
        '',
        'None.',
      ),
    );
  });

  it('a directory reference adds the count of its changed files and links with `/tree/`', () => {
    const walkthrough: Walkthrough = {
      rows: [
        {
          id: 'OR-14',
          invariant: 'The customer messages of a case do not change once written.',
          touched: true,
          implementationTouched: true,
          validationTouched: false,
          needsReview: true,
          implemented: [
            {
              ref: 'packages/evals/cases/',
              file: 'packages/evals/cases/',
              state: 'changed',
              changedFiles: [
                'packages/evals/cases/late-order.yaml',
                'packages/evals/cases/refund-cap.yaml',
              ],
            },
          ],
          validated: [],
        },
      ],
      unlisted: [],
      problems: [],
    };
    expect(renderMarkdown(walkthrough, LINKED)).toBe(
      page(
        '## Invariants touched',
        '',
        '### OR-14',
        '',
        'The customer messages of a case do not change once written.',
        '',
        '- implemented: [`packages/evals/cases/`](https://github.com/owner/name/tree/abc123/packages/evals/cases/): changed (2 files)',
        '- validated, review: a person reads every change to the implementing code',
        '',
        '## Changed files with no listed invariant',
        '',
        'None.',
      ),
    );
  });
});

describe('renderMarkdown: without `repo` or `head`', () => {
  const walkthrough: Walkthrough = {
    rows: [
      {
        id: 'OR-1',
        invariant: 'The script passes.',
        touched: true,
        implementationTouched: true,
        validationTouched: true,
        needsReview: false,
        implemented: [
          { ref: 'scripts/check.mjs', file: 'scripts/check.mjs', state: 'changed' },
          {
            ref: 'lib/',
            file: 'lib/',
            state: 'changed',
            changedFiles: ['lib/one.ts', 'lib/two.ts'],
          },
        ],
        validated: [
          {
            ref: 'scripts/check.mjs',
            label: 'script',
            file: 'scripts/check.mjs',
            state: 'changed',
          },
        ],
      },
    ],
    unlisted: [],
    problems: [],
  };

  const incomplete: Array<[name: string, given: { repo?: string; head?: string }]> = [
    ['neither', {}],
    ['`repo` alone', { repo: 'owner/name' }],
    ['`head` alone', { head: 'abc123' }],
  ];
  for (const [name, given] of incomplete) {
    it(`with ${name}, a target is the reference in backticks, with no link`, () => {
      expect(renderMarkdown(walkthrough, given)).toBe(
        page(
          '## Invariants touched',
          '',
          '### OR-1',
          '',
          'The script passes.',
          '',
          '- implemented: `scripts/check.mjs`: changed',
          '- implemented: `lib/`: changed (2 files)',
          '- validated, script: `scripts/check.mjs`: changed',
          '',
          '## Changed files with no listed invariant',
          '',
          'None.',
        ),
      );
    });
  }

  it('a reference with a line is followed by `(file:line)`', () => {
    const named: Walkthrough = {
      rows: [
        {
          id: 'OR-1',
          invariant: 'Alpha holds.',
          touched: true,
          implementationTouched: true,
          validationTouched: false,
          needsReview: true,
          implemented: [
            { ref: 'src/a.ts#alpha', file: 'src/a.ts', line: 5, state: 'changed-at-or-below' },
          ],
          validated: [],
        },
      ],
      unlisted: [],
      problems: [],
    };
    const output = renderMarkdown(named, {});
    // The spec does not give what stands between the reference and
    // `(file:line)`, so the line is compared as its two given halves.
    expect(output).toContain('\n- implemented: `src/a.ts#alpha`');
    expect(output).toContain('(src/a.ts:5): changed at or below the definition\n');
    expect(output).not.toContain('](');
  });
});

describe('renderMarkdown: empty sections', () => {
  it('when no row is touched the first section reads `None.`', () => {
    const walkthrough: Walkthrough = {
      rows: [
        {
          id: 'OR-1',
          invariant: 'A rule the diff leaves alone.',
          touched: false,
          implementationTouched: false,
          validationTouched: false,
          needsReview: true,
          implemented: [{ ref: 'src/a.ts#alpha', file: 'src/a.ts', line: 5, state: 'unchanged' }],
          validated: [],
        },
      ],
      unlisted: ['docs/notes.md', 'src/report.ts'],
      problems: [],
    };
    expect(renderMarkdown(walkthrough, LINKED)).toBe(
      page(
        '## Invariants touched',
        '',
        'None.',
        '',
        '## Changed files with no listed invariant',
        '',
        '- `docs/notes.md`',
        '- `src/report.ts`',
      ),
    );
  });

  it('when no changed file is unlisted the second section reads `None.`', () => {
    const walkthrough: Walkthrough = {
      rows: [
        {
          id: 'OR-1',
          invariant: 'A rule the diff leaves alone.',
          touched: false,
          implementationTouched: false,
          validationTouched: false,
          needsReview: true,
          implemented: [
            { ref: 'src/a.ts#alpha', file: 'src/a.ts', line: 5, state: 'changed-above' },
          ],
          validated: [],
        },
      ],
      unlisted: [],
      problems: [],
    };
    expect(renderMarkdown(walkthrough, LINKED)).toBe(
      page(
        '## Invariants touched',
        '',
        'None.',
        '',
        '## Changed files with no listed invariant',
        '',
        'None.',
      ),
    );
  });
});

describe('renderMarkdown: problems', () => {
  it('a reference with a problem reads so in its row, and a third section lists every problem', () => {
    const walkthrough: Walkthrough = {
      rows: [
        {
          id: 'OR-1',
          invariant: 'A touched rule with two references that do not resolve.',
          touched: true,
          implementationTouched: true,
          validationTouched: false,
          needsReview: false,
          implemented: [
            { ref: 'src/a.ts#alpha', file: 'src/a.ts', line: 5, state: 'changed-at-or-below' },
            { ref: 'src/a.ts#beta', problem: 'not-found' },
          ],
          validated: [{ ref: 'src/a.test.ts#alpha holds', label: 'unit', problem: 'ambiguous' }],
        },
        {
          id: 'OR-2',
          invariant: 'An untouched rule whose file is gone.',
          touched: false,
          implementationTouched: false,
          validationTouched: false,
          needsReview: true,
          implemented: [{ ref: 'src/gone.ts', problem: 'missing-file' }],
          validated: [],
        },
      ],
      unlisted: [],
      problems: [
        { id: 'OR-1', ref: 'src/a.ts#beta', problem: 'not-found' },
        { id: 'OR-1', ref: 'src/a.test.ts#alpha holds', problem: 'ambiguous' },
        { id: 'OR-2', ref: 'src/gone.ts', problem: 'missing-file' },
      ],
    };
    expect(renderMarkdown(walkthrough, LINKED)).toBe(
      page(
        '## Invariants touched',
        '',
        '### OR-1',
        '',
        'A touched rule with two references that do not resolve.',
        '',
        '- implemented: [`src/a.ts#alpha`](https://github.com/owner/name/blob/abc123/src/a.ts#L5): changed at or below the definition',
        '- implemented: `src/a.ts#beta`: problem: not-found',
        '- validated, unit: `src/a.test.ts#alpha holds`: problem: ambiguous',
        '',
        '## Changed files with no listed invariant',
        '',
        'None.',
        '',
        '## Problems',
        '',
        '- OR-1 `src/a.ts#beta`: not-found',
        '- OR-1 `src/a.test.ts#alpha holds`: ambiguous',
        '- OR-2 `src/gone.ts`: missing-file',
      ),
    );
  });
});
