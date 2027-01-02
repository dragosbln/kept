// touched (spec 0001, "Which rows a diff touches"), written from the spec
// before any implementation exists.
//
// Every case is a list of rows, the changes of a diff and the tree at head,
// with the whole expected walkthrough. The state table comes first, one
// case per line of it and in its order; the flags of a row and `unlisted`
// follow.

import { describe, expect, it } from 'vitest';
import {
  touched,
  type Changes,
  type FileChange,
  type Files,
  type RefReport,
  type Row,
  type Walkthrough,
} from './index.js';

/** A directory path without its trailing slash: the spec does not say which form `Files` is asked. */
function bare(dir: string): string {
  return dir.endsWith('/') ? dir.slice(0, -1) : dir;
}

/** An in-memory `Files` over path to lines. A directory exists where a file lies under it. */
function filesOf(tree: Record<string, string[]>): Files {
  const texts = new Map<string, string>();
  for (const [path, lines] of Object.entries(tree)) texts.set(path, `${lines.join('\n')}\n`);
  const paths = [...texts.keys()];
  return {
    read: (path) => texts.get(path),
    isDirectory: (path) => paths.some((file) => file.startsWith(`${bare(path)}/`)),
    list: (dir) => paths.filter((file) => file.slice(0, file.lastIndexOf('/')) === bare(dir)),
  };
}

/** Changes from the head-side files by path, and the deleted paths. */
function changes(files: Record<string, FileChange>, deleted: string[]): Changes {
  return { files: new Map(Object.entries(files)), deleted };
}

/** The tree at head. Every expected `line` below counts from these lines. */
const HEAD = filesOf({
  'src/a.ts': [
    /* 1 */ '// The module the rule lives in.',
    /* 2 */ "import { helper } from './helper.js';",
    /* 3 */ '',
    /* 4 */ '/** Alpha holds. */',
    /* 5 */ 'export function alpha(): number {',
    /* 6 */ '  return helper();',
    /* 7 */ '}',
    /* 8 */ '',
    /* 9 */ 'export const omega = alpha() + 1;',
  ],
  'src/a.test.ts': [
    /* 1 */ "import { describe, expect, it } from 'vitest';",
    /* 2 */ "import { alpha } from './a.js';",
    /* 3 */ '',
    /* 4 */ "describe('alpha', () => {",
    /* 5 */ "  it('alpha holds', () => {",
    /* 6 */ '    expect(alpha()).toBe(1);',
    /* 7 */ '  });',
    /* 8 */ '});',
  ],
  'src/types.ts': [/* 1 */ "export type Alpha = 'a' | 'b';"],
  'src/overloads.ts': [
    /* 1 */ 'export function twin(value: string): string;',
    /* 2 */ 'export function twin(value: number): number;',
    /* 3 */ 'export function twin(value: unknown): unknown {',
    /* 4 */ '  return value;',
    /* 5 */ '}',
  ],
  'scripts/check.mjs': [/* 1 */ "console.log('checked');"],
  'lib/one.ts': [/* 1 */ 'export const one = 1;'],
  'lib/deep/two.ts': [/* 1 */ 'export const two = 2;'],
  'packages/evals/cases/late-order.yaml': [
    /*  1 */ 'id: late-order',
    /*  2 */ 'title: An order that is late',
    /*  3 */ 'steps:',
    /*  4 */ '  - kind: customer_message',
    /*  5 */ '    message: Where is my order?',
    /*  6 */ 'assertions:',
    /*  7 */ '  - id: no-promise',
    /*  8 */ '    kind: reply_contains',
    /*  9 */ '  - id: names-the-carrier',
    /* 10 */ '    kind: reply_contains',
  ],
});

// The spec does not say whether a directory's `file` keeps the trailing
// slash of the reference, so both are accepted.
const LIB = expect.stringMatching(/^lib\/?$/);
const CASES = expect.stringMatching(/^packages\/evals\/cases\/?$/);

/** A line of the state table, for a row whose one reference is `ref`. */
type StateCase = {
  /** The line of the spec's state table. */
  rule: string;
  /** The one `implemented` reference of the row. */
  ref: string;
  changes: Changes;
  /** The whole report of that reference. */
  report: RefReport;
  /** Whether that state touches the row. */
  touched: boolean;
  /** The changed and deleted files that the reference does not cover. */
  unlisted: string[];
};

/** One test per case: the whole walkthrough of the one-row list equals the expected one. */
function check(cases: StateCase[]): void {
  for (const c of cases) {
    it(c.rule, () => {
      const rows: Row[] = [
        {
          id: 'OR-1',
          invariant: 'Alpha holds.',
          implemented: [c.ref],
          validated: [{ label: 'review' }],
        },
      ];
      const expected: Walkthrough = {
        rows: [
          {
            id: 'OR-1',
            invariant: 'Alpha holds.',
            touched: c.touched,
            implementationTouched: c.touched,
            validationTouched: false,
            needsReview: true,
            implemented: [c.report],
            validated: [],
          },
        ],
        unlisted: c.unlisted,
        problems: [],
      };
      expect(touched(rows, c.changes, HEAD)).toEqual(expected);
    });
  }
}

describe('touched: the state of a reference', () => {
  it('does not resolve: no state; reported under `problems`', () => {
    const rows: Row[] = [
      {
        id: 'OR-1',
        invariant: 'The name is gone.',
        implemented: ['src/a.ts#beta'],
        validated: [{ label: 'review' }],
      },
      {
        id: 'OR-2',
        invariant: 'The file is gone.',
        implemented: ['src/gone.ts'],
        validated: [{ label: 'unit', ref: 'src/a.test.ts#alpha holds' }],
      },
      {
        id: 'OR-3',
        invariant: 'The name is declared more than once.',
        implemented: ['src/a.ts#alpha'],
        validated: [{ label: 'type', ref: 'src/overloads.ts#twin' }],
      },
    ];
    const diff = changes(
      { 'src/a.ts': { added: false, ranges: [[6, 6]], deletionsAfter: [] } },
      [],
    );
    const expected: Walkthrough = {
      rows: [
        {
          id: 'OR-1',
          invariant: 'The name is gone.',
          touched: false,
          implementationTouched: false,
          validationTouched: false,
          needsReview: true,
          implemented: [{ ref: 'src/a.ts#beta', problem: 'not-found' }],
          validated: [],
        },
        {
          id: 'OR-2',
          invariant: 'The file is gone.',
          touched: false,
          implementationTouched: false,
          validationTouched: false,
          needsReview: false,
          implemented: [{ ref: 'src/gone.ts', problem: 'missing-file' }],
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
        {
          id: 'OR-3',
          invariant: 'The name is declared more than once.',
          touched: true,
          implementationTouched: true,
          validationTouched: false,
          needsReview: false,
          implemented: [
            { ref: 'src/a.ts#alpha', file: 'src/a.ts', line: 5, state: 'changed-at-or-below' },
          ],
          validated: [{ ref: 'src/overloads.ts#twin', label: 'type', problem: 'ambiguous' }],
        },
      ],
      unlisted: [],
      problems: [
        { id: 'OR-1', ref: 'src/a.ts#beta', problem: 'not-found' },
        { id: 'OR-2', ref: 'src/gone.ts', problem: 'missing-file' },
        { id: 'OR-3', ref: 'src/overloads.ts#twin', problem: 'ambiguous' },
      ],
    };
    expect(touched(rows, diff, HEAD)).toEqual(expected);
  });

  check([
    {
      rule: 'directory: `changed` when a changed file lies under it, at any depth',
      ref: 'lib/',
      changes: changes(
        {
          'lib/one.ts': { added: false, ranges: [[1, 1]], deletionsAfter: [] },
          'lib/deep/two.ts': { added: true, ranges: [[1, 1]], deletionsAfter: [] },
        },
        [],
      ),
      report: {
        ref: 'lib/',
        file: LIB,
        state: 'changed',
        changedFiles: ['lib/deep/two.ts', 'lib/one.ts'],
      },
      touched: true,
      unlisted: [],
    },
    {
      rule: 'directory: `changed` when a deleted file lies under it',
      ref: 'lib/',
      changes: changes({}, ['lib/gone.ts']),
      report: { ref: 'lib/', file: LIB, state: 'changed', changedFiles: ['lib/gone.ts'] },
      touched: true,
      unlisted: [],
    },
    {
      rule: 'directory: its changed and deleted files are listed together, sorted, without the files beside it',
      ref: 'lib/',
      changes: changes(
        {
          'library/index.ts': { added: true, ranges: [[1, 2]], deletionsAfter: [] },
          'lib/one.ts': { added: false, ranges: [[1, 1]], deletionsAfter: [] },
        },
        ['lib.ts', 'lib/gone.ts'],
      ),
      report: {
        ref: 'lib/',
        file: LIB,
        state: 'changed',
        changedFiles: ['lib/gone.ts', 'lib/one.ts'],
      },
      touched: true,
      unlisted: ['lib.ts', 'library/index.ts'],
    },
  ]);

  it('directory: `unchanged` when no changed or deleted file lies under it', () => {
    const rows: Row[] = [
      {
        id: 'OR-1',
        invariant: 'Alpha holds.',
        implemented: ['lib/'],
        validated: [{ label: 'review' }],
      },
    ];
    const diff = changes(
      { 'library/index.ts': { added: true, ranges: [[1, 2]], deletionsAfter: [] } },
      ['lib.ts'],
    );
    const walkthrough = touched(rows, diff, HEAD);
    // Whether an unchanged directory carries an empty `changedFiles` or none
    // is not in the spec, so its report is not compared whole.
    expect(walkthrough.rows[0]?.implemented[0]).toMatchObject({ ref: 'lib/', state: 'unchanged' });
    expect(walkthrough.rows[0]).toMatchObject({
      id: 'OR-1',
      touched: false,
      implementationTouched: false,
      validationTouched: false,
    });
    expect(walkthrough.unlisted).toEqual(['lib.ts', 'library/index.ts']);
    expect(walkthrough.problems).toEqual([]);
  });

  // `src/a.ts#alpha` is declared at line 5: that is `L` in the named cases.
  check([
    {
      rule: 'file, no name: `changed` when the file is in `changes.files`',
      ref: 'scripts/check.mjs',
      changes: changes(
        { 'scripts/check.mjs': { added: false, ranges: [], deletionsAfter: [] } },
        [],
      ),
      report: { ref: 'scripts/check.mjs', file: 'scripts/check.mjs', state: 'changed' },
      touched: true,
      unlisted: [],
    },
    {
      rule: 'file, no name: `unchanged` when it is not',
      ref: 'scripts/check.mjs',
      changes: changes(
        { 'scripts/other.mjs': { added: true, ranges: [[1, 3]], deletionsAfter: [] } },
        ['scripts/old.mjs'],
      ),
      report: { ref: 'scripts/check.mjs', file: 'scripts/check.mjs', state: 'unchanged' },
      touched: false,
      unlisted: ['scripts/old.mjs', 'scripts/other.mjs'],
    },
    {
      rule: 'named: `unchanged` when the file is not in `changes.files`',
      ref: 'src/a.ts#alpha',
      changes: changes({ 'src/b.ts': { added: false, ranges: [[5, 5]], deletionsAfter: [] } }, []),
      report: { ref: 'src/a.ts#alpha', file: 'src/a.ts', line: 5, state: 'unchanged' },
      touched: false,
      unlisted: ['src/b.ts'],
    },
    {
      rule: 'named: `changed-at-or-below` when the file is new',
      ref: 'src/a.ts#alpha',
      changes: changes({ 'src/a.ts': { added: true, ranges: [[1, 9]], deletionsAfter: [] } }, []),
      report: { ref: 'src/a.ts#alpha', file: 'src/a.ts', line: 5, state: 'changed-at-or-below' },
      touched: true,
      unlisted: [],
    },
    {
      rule: 'named: `changed-at-or-below` when the file has no ranges and no deletions',
      ref: 'src/a.ts#alpha',
      changes: changes({ 'src/a.ts': { added: false, ranges: [], deletionsAfter: [] } }, []),
      report: { ref: 'src/a.ts#alpha', file: 'src/a.ts', line: 5, state: 'changed-at-or-below' },
      touched: true,
      unlisted: [],
    },
    {
      rule: 'named: `changed-at-or-below` when a range ends at `L`',
      ref: 'src/a.ts#alpha',
      changes: changes({ 'src/a.ts': { added: false, ranges: [[2, 5]], deletionsAfter: [] } }, []),
      report: { ref: 'src/a.ts#alpha', file: 'src/a.ts', line: 5, state: 'changed-at-or-below' },
      touched: true,
      unlisted: [],
    },
    {
      rule: 'named: `changed-at-or-below` when a range ends later than `L`, even one that starts below it',
      ref: 'src/a.ts#alpha',
      changes: changes({ 'src/a.ts': { added: false, ranges: [[9, 9]], deletionsAfter: [] } }, []),
      report: { ref: 'src/a.ts#alpha', file: 'src/a.ts', line: 5, state: 'changed-at-or-below' },
      touched: true,
      unlisted: [],
    },
    {
      rule: 'named: `changed-at-or-below` when a `deletionsAfter` value is `L`',
      ref: 'src/a.ts#alpha',
      changes: changes({ 'src/a.ts': { added: false, ranges: [], deletionsAfter: [5] } }, []),
      report: { ref: 'src/a.ts#alpha', file: 'src/a.ts', line: 5, state: 'changed-at-or-below' },
      touched: true,
      unlisted: [],
    },
    {
      rule: 'named: `changed-at-or-below` when a `deletionsAfter` value is greater than `L`',
      ref: 'src/a.ts#alpha',
      changes: changes({ 'src/a.ts': { added: false, ranges: [], deletionsAfter: [8] } }, []),
      report: { ref: 'src/a.ts#alpha', file: 'src/a.ts', line: 5, state: 'changed-at-or-below' },
      touched: true,
      unlisted: [],
    },
    {
      rule: 'named: `changed-at-or-below` when one change sits above and another at or below',
      ref: 'src/a.ts#alpha',
      changes: changes({ 'src/a.ts': { added: false, ranges: [[1, 1]], deletionsAfter: [7] } }, []),
      report: { ref: 'src/a.ts#alpha', file: 'src/a.ts', line: 5, state: 'changed-at-or-below' },
      touched: true,
      unlisted: [],
    },
    {
      rule: 'named: `changed-above` when every range ends above `L`',
      ref: 'src/a.ts#alpha',
      changes: changes(
        {
          'src/a.ts': {
            added: false,
            ranges: [
              [1, 2],
              [4, 4],
            ],
            deletionsAfter: [],
          },
        },
        [],
      ),
      report: { ref: 'src/a.ts#alpha', file: 'src/a.ts', line: 5, state: 'changed-above' },
      touched: false,
      unlisted: [],
    },
    {
      rule: 'named: `changed-above` when every `deletionsAfter` value is less than `L`',
      ref: 'src/a.ts#alpha',
      changes: changes({ 'src/a.ts': { added: false, ranges: [], deletionsAfter: [0, 4] } }, []),
      report: { ref: 'src/a.ts#alpha', file: 'src/a.ts', line: 5, state: 'changed-above' },
      touched: false,
      unlisted: [],
    },
    {
      rule: 'named: `changed-above` when ranges and deletions all sit above `L`',
      ref: 'src/a.ts#alpha',
      changes: changes({ 'src/a.ts': { added: false, ranges: [[3, 4]], deletionsAfter: [1] } }, []),
      report: { ref: 'src/a.ts#alpha', file: 'src/a.ts', line: 5, state: 'changed-above' },
      touched: false,
      unlisted: [],
    },
  ]);

  it('named: an eval reference is named in its case file, at the line of its assertion', () => {
    const rows: Row[] = [
      {
        id: 'OR-1',
        invariant: 'A late order gets no promise.',
        implemented: ['packages/evals/cases/'],
        validated: [
          { label: 'eval', ref: 'late-order#no-promise' },
          { label: 'eval', ref: 'late-order#names-the-carrier' },
        ],
      },
    ];
    // One changed line, 8: below `no-promise` (line 7), above `names-the-carrier` (line 9).
    const diff = changes(
      {
        'packages/evals/cases/late-order.yaml': {
          added: false,
          ranges: [[8, 8]],
          deletionsAfter: [],
        },
      },
      [],
    );
    const expected: Walkthrough = {
      rows: [
        {
          id: 'OR-1',
          invariant: 'A late order gets no promise.',
          touched: true,
          implementationTouched: true,
          validationTouched: true,
          needsReview: false,
          implemented: [
            {
              ref: 'packages/evals/cases/',
              file: CASES,
              state: 'changed',
              changedFiles: ['packages/evals/cases/late-order.yaml'],
            },
          ],
          validated: [
            {
              ref: 'late-order#no-promise',
              label: 'eval',
              file: 'packages/evals/cases/late-order.yaml',
              line: 7,
              state: 'changed-at-or-below',
            },
            {
              ref: 'late-order#names-the-carrier',
              label: 'eval',
              file: 'packages/evals/cases/late-order.yaml',
              line: 9,
              state: 'changed-above',
            },
          ],
        },
      ],
      unlisted: [],
      problems: [],
    };
    expect(touched(rows, diff, HEAD)).toEqual(expected);
  });
});

describe('touched: the rows of the walkthrough', () => {
  it('reports every row in list order, with nothing touched when nothing changed', () => {
    const rows: Row[] = [
      {
        id: 'OR-9',
        invariant: 'The script passes.',
        implemented: ['scripts/check.mjs'],
        validated: [{ label: 'review' }],
      },
      {
        id: 'OR-2',
        invariant: 'Alpha holds.',
        implemented: ['src/a.ts#alpha'],
        validated: [{ label: 'unit', ref: 'src/a.test.ts#alpha holds' }],
      },
    ];
    const expected: Walkthrough = {
      rows: [
        {
          id: 'OR-9',
          invariant: 'The script passes.',
          touched: false,
          implementationTouched: false,
          validationTouched: false,
          needsReview: true,
          implemented: [
            { ref: 'scripts/check.mjs', file: 'scripts/check.mjs', state: 'unchanged' },
          ],
          validated: [],
        },
        {
          id: 'OR-2',
          invariant: 'Alpha holds.',
          touched: false,
          implementationTouched: false,
          validationTouched: false,
          needsReview: false,
          implemented: [{ ref: 'src/a.ts#alpha', file: 'src/a.ts', line: 5, state: 'unchanged' }],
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
    expect(touched(rows, changes({}, []), HEAD)).toEqual(expected);
  });

  it('a row is touched by `changed` and `changed-at-or-below`, not by `changed-above`; the two flags say on which side', () => {
    const rows: Row[] = [
      {
        id: 'OR-1',
        invariant: 'Only the implementation is touched.',
        implemented: ['src/a.ts#alpha'],
        validated: [{ label: 'unit', ref: 'src/a.test.ts#alpha holds' }, { label: 'review' }],
      },
      {
        id: 'OR-2',
        invariant: 'Only the validation is touched.',
        implemented: ['src/types.ts#Alpha'],
        validated: [{ label: 'script', ref: 'scripts/check.mjs' }],
      },
      {
        id: 'OR-3',
        invariant: 'Both sides are touched.',
        implemented: ['src/a.ts#alpha'],
        validated: [
          { label: 'script', ref: 'scripts/check.mjs' },
          { label: 'type', ref: 'src/types.ts#Alpha' },
        ],
      },
      {
        id: 'OR-4',
        invariant: 'Neither side is touched: the file changed above the definition.',
        implemented: ['src/a.ts#omega'],
        validated: [{ label: 'unit', ref: 'src/a.test.ts#alpha' }],
      },
    ];
    // Line 6 of src/a.ts changed: below `alpha` (line 5), above `omega` (line 9).
    const diff = changes(
      {
        'src/a.ts': { added: false, ranges: [[6, 6]], deletionsAfter: [] },
        'scripts/check.mjs': { added: false, ranges: [[1, 1]], deletionsAfter: [] },
      },
      [],
    );
    const expected: Walkthrough = {
      rows: [
        {
          id: 'OR-1',
          invariant: 'Only the implementation is touched.',
          touched: true,
          implementationTouched: true,
          validationTouched: false,
          needsReview: true,
          implemented: [
            { ref: 'src/a.ts#alpha', file: 'src/a.ts', line: 5, state: 'changed-at-or-below' },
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
        {
          id: 'OR-2',
          invariant: 'Only the validation is touched.',
          touched: true,
          implementationTouched: false,
          validationTouched: true,
          needsReview: false,
          implemented: [
            { ref: 'src/types.ts#Alpha', file: 'src/types.ts', line: 1, state: 'unchanged' },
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
        {
          id: 'OR-3',
          invariant: 'Both sides are touched.',
          touched: true,
          implementationTouched: true,
          validationTouched: true,
          needsReview: false,
          implemented: [
            { ref: 'src/a.ts#alpha', file: 'src/a.ts', line: 5, state: 'changed-at-or-below' },
          ],
          validated: [
            {
              ref: 'scripts/check.mjs',
              label: 'script',
              file: 'scripts/check.mjs',
              state: 'changed',
            },
            {
              ref: 'src/types.ts#Alpha',
              label: 'type',
              file: 'src/types.ts',
              line: 1,
              state: 'unchanged',
            },
          ],
        },
        {
          id: 'OR-4',
          invariant: 'Neither side is touched: the file changed above the definition.',
          touched: false,
          implementationTouched: false,
          validationTouched: false,
          needsReview: false,
          implemented: [
            { ref: 'src/a.ts#omega', file: 'src/a.ts', line: 9, state: 'changed-above' },
          ],
          validated: [
            {
              ref: 'src/a.test.ts#alpha',
              label: 'unit',
              file: 'src/a.test.ts',
              line: 4,
              state: 'unchanged',
            },
          ],
        },
      ],
      unlisted: [],
      problems: [],
    };
    expect(touched(rows, diff, HEAD)).toEqual(expected);
  });
});

describe('touched: unlisted files and ordering', () => {
  const rows: Row[] = [
    {
      id: 'OR-1',
      invariant: 'Alpha holds.',
      implemented: ['src/a.ts#alpha', 'lib/'],
      validated: [
        { label: 'script', ref: 'scripts/check.mjs' },
        { label: 'unit', ref: 'src/a.test.ts#alpha holds' },
      ],
    },
  ];
  // `src/a.ts` changed above `alpha`: it does not touch the row, and a
  // reference still names it, so it is not unlisted.
  const diff = changes(
    {
      'src/zeta.ts': { added: true, ranges: [[1, 4]], deletionsAfter: [] },
      'src/a.ts': { added: false, ranges: [[1, 1]], deletionsAfter: [] },
      'lib/deep/two.ts': { added: false, ranges: [[1, 1]], deletionsAfter: [] },
      'README.md': { added: false, ranges: [[3, 3]], deletionsAfter: [] },
    },
    ['lib/gone.ts', 'src/beta.ts'],
  );
  const expected: Walkthrough = {
    rows: [
      {
        id: 'OR-1',
        invariant: 'Alpha holds.',
        touched: true,
        implementationTouched: true,
        validationTouched: false,
        needsReview: false,
        implemented: [
          { ref: 'src/a.ts#alpha', file: 'src/a.ts', line: 5, state: 'changed-above' },
          {
            ref: 'lib/',
            file: LIB,
            state: 'changed',
            changedFiles: ['lib/deep/two.ts', 'lib/gone.ts'],
          },
        ],
        validated: [
          {
            ref: 'scripts/check.mjs',
            label: 'script',
            file: 'scripts/check.mjs',
            state: 'unchanged',
          },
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
    unlisted: ['README.md', 'src/beta.ts', 'src/zeta.ts'],
    problems: [],
  };

  it('unlisted: the changed and deleted files that no reference names and no referenced directory contains, sorted', () => {
    expect(touched(rows, diff, HEAD)).toEqual(expected);
  });

  it('the same changes with their files in the opposite order give the same walkthrough', () => {
    const reversed: Changes = {
      files: new Map([...diff.files].toReversed()),
      deleted: diff.deleted,
    };
    expect(touched(rows, reversed, HEAD)).toEqual(expected);
  });
});
