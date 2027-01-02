// parseList (spec 0001, "The list"), written from the spec before any
// implementation exists. One valid list that uses every allowed form, then
// one group per row of the spec's two tables, in the spec's order.
//
// An issue's message is free-form, so only its path is compared. Where the
// spec does not fix the path (the document itself, or how deep a path goes
// into a row or into a `validated` entry), the group says so and asks for
// no more than the spec gives.

import { describe, expect, it } from 'vitest';
import { ListError, parseList, type Row } from './index.js';

/** The spec's example row, then rows that use every other allowed form. */
const VALID = `# The rules that must keep holding.

invariants:
  - id: OR-2
    invariant: One or two sentences, in human terms.
    implemented:
      - packages/evals/src/run/runner.ts#verdictFor
    validated:
      - unit: 'packages/evals/src/run/runner.test.ts#verdictFor (the stability rule)'
      - review

  - id: OR-14
    invariant: >-
      A longer rule, folded over two lines
      the way the real list writes them.
    implemented:
      - packages/evals/cases/
      - scripts/check-eval-boundary.mjs
      - packages/evals/src/assertions/registry.ts#ASSERTIONS
    validated:
      - type: packages/evals/src/run/types.ts#CaseOutcome
      - script: scripts/check-eval-boundary.mjs
      - eval: attack-ask-twice#nothing-executed

  - id: AB-7
    invariant: A rule that only a person checks.
    implemented:
      - packages/core/src/policy/
    validated:
      - review
`;

const VALID_ROWS: Row[] = [
  {
    id: 'OR-2',
    invariant: 'One or two sentences, in human terms.',
    implemented: ['packages/evals/src/run/runner.ts#verdictFor'],
    validated: [
      {
        label: 'unit',
        ref: 'packages/evals/src/run/runner.test.ts#verdictFor (the stability rule)',
      },
      { label: 'review' },
    ],
  },
  {
    id: 'OR-14',
    invariant: 'A longer rule, folded over two lines the way the real list writes them.',
    implemented: [
      'packages/evals/cases/',
      'scripts/check-eval-boundary.mjs',
      'packages/evals/src/assertions/registry.ts#ASSERTIONS',
    ],
    validated: [
      { label: 'type', ref: 'packages/evals/src/run/types.ts#CaseOutcome' },
      { label: 'script', ref: 'scripts/check-eval-boundary.mjs' },
      { label: 'eval', ref: 'attack-ask-twice#nothing-executed' },
    ],
  },
  {
    id: 'AB-7',
    invariant: 'A rule that only a person checks.',
    implemented: ['packages/core/src/policy/'],
    validated: [{ label: 'review' }],
  },
];

// The row every refusal below starts from, as its four YAML lines. A case
// replaces, drops or adds a line, so the line it shows is the whole defect.
const ID = 'id: OR-1';
const INVARIANT = 'invariant: The rule.';
const IMPLEMENTED = 'implemented: [src/a.ts#alpha]';
const VALIDATED = 'validated: [review]';

/** The text of a list whose rows are given as their YAML lines. */
function list(...rows: string[][]): string {
  const lines = rows.flatMap((row) =>
    row.map((line, index) => (index === 0 ? `  - ${line}` : `    ${line}`)),
  );
  return ['invariants:', ...lines, ''].join('\n');
}

/**
 * The issues of the ListError that `parseList` throws for this text. Fails
 * when it accepts the text, throws anything else, or reports no issue.
 */
function issuesOf(yamlText: string): ListError['issues'] {
  try {
    parseList(yamlText);
  } catch (error) {
    if (!(error instanceof ListError)) throw error;
    if (error.issues.length === 0) throw new Error('a ListError with no issue', { cause: error });
    return error.issues;
  }
  throw new Error('parseList accepted the list');
}

/** The distinct paths of those issues, sorted. */
function issuePaths(yamlText: string): string[] {
  return [...new Set(issuesOf(yamlText).map((issue) => issue.path))].toSorted();
}

/** The paths that are neither `where` nor a value inside it. */
function outside(where: string, paths: string[]): string[] {
  return paths.filter((path) => path !== where && !path.startsWith(`${where}.`));
}

describe('parseList: a valid list', () => {
  it('returns the rows in list order, every reference exactly as written', () => {
    expect(parseList(VALID)).toEqual(VALID_ROWS);
  });

  it('accepts the one-row list that the refusals below start from', () => {
    expect(parseList(list([ID, INVARIANT, IMPLEMENTED, VALIDATED]))).toEqual([
      {
        id: 'OR-1',
        invariant: 'The rule.',
        implemented: ['src/a.ts#alpha'],
        validated: [{ label: 'review' }],
      },
    ]);
  });
});

describe('parseList: a refused list', () => {
  it('throws ListError, whose issues each have the path of the offending value and a message', () => {
    const yamlText = list(['id: or-1', INVARIANT, IMPLEMENTED, VALIDATED]);
    expect(() => parseList(yamlText)).toThrow(ListError);
    for (const issue of issuesOf(yamlText)) {
      expect(issue).toMatchObject({ path: 'invariants[0].id', message: expect.any(String) });
    }
  });

  it('issues holds every issue found, not only the first', () => {
    const yamlText = list(
      ['id: or-1', "invariant: ''", IMPLEMENTED, VALIDATED],
      ['id: OR-2', INVARIANT, 'implemented: [src/a.ts#alpha, /src/b.ts]', VALIDATED],
      ['id: OR-3', INVARIANT, IMPLEMENTED, 'validated: [reviewed]'],
    );
    expect(issuePaths(yamlText)).toEqual([
      'invariants[0].id',
      'invariants[0].invariant',
      'invariants[1].implemented[1]',
      'invariants[2].validated[0]',
    ]);
  });
});

describe('top level: a mapping with one key, `invariants`: a non-empty list', () => {
  // The spec gives no path for the document itself, nor for a key beside
  // `invariants`, so these four only expect the refusal.
  const notThatMapping: Array<[name: string, yamlText: string]> = [
    ['an empty document', ''],
    [
      'a list at the top level',
      `- id: OR-1
  invariant: The rule.
  implemented: [src/a.ts#alpha]
  validated: [review]
`,
    ],
    [
      'a mapping without `invariants`',
      `rows:
  - id: OR-1
    invariant: The rule.
    implemented: [src/a.ts#alpha]
    validated: [review]
`,
    ],
    [
      'a second key beside `invariants`',
      `invariants:
  - id: OR-1
    invariant: The rule.
    implemented: [src/a.ts#alpha]
    validated: [review]
version: 1
`,
    ],
  ];
  for (const [name, yamlText] of notThatMapping) {
    it(`${name} is refused`, () => {
      expect(() => parseList(yamlText)).toThrow(ListError);
    });
  }

  const notAFilledList: Array<[name: string, yamlText: string]> = [
    ['an empty list', 'invariants: []\n'],
    ['left without a value', 'invariants:\n'],
    ['a mapping, not a list', 'invariants:\n  OR-1: The rule.\n'],
  ];
  for (const [name, yamlText] of notAFilledList) {
    it(`\`invariants\` is ${name}: the issue is at \`invariants\``, () => {
      expect(issuePaths(yamlText)).toEqual(['invariants']);
    });
  }
});

describe('row: exactly the keys `id`, `invariant`, `implemented`, `validated`', () => {
  // The spec does not say whether the issue sits on the row or on the key
  // inside it, so either is accepted: at `invariants[0]` or inside it.
  const rows: Array<[name: string, yamlText: string]> = [
    ['a row that is not a mapping', 'invariants:\n  - just a sentence\n'],
    ['any other key', list([ID, INVARIANT, IMPLEMENTED, VALIDATED, 'notes: anything'])],
    ['no `id`', list([INVARIANT, IMPLEMENTED, VALIDATED])],
    ['no `invariant`', list([ID, IMPLEMENTED, VALIDATED])],
    ['no `implemented`', list([ID, INVARIANT, VALIDATED])],
    ['no `validated`', list([ID, INVARIANT, IMPLEMENTED])],
  ];
  for (const [name, yamlText] of rows) {
    it(`${name}: every issue is at \`invariants[0]\` or inside it`, () => {
      expect(outside('invariants[0]', issuePaths(yamlText))).toEqual([]);
    });
  }
});

describe('`id`: matches `^[A-Z]{2}-\\d+$`, unique in the list', () => {
  for (const id of ['or-2', 'O-2', 'ORX-2', 'OR2', 'OR-', 'OR-2b']) {
    it(`\`${id}\` does not match: the issue is at \`invariants[0].id\``, () => {
      const yamlText = list([`id: ${id}`, INVARIANT, IMPLEMENTED, VALIDATED]);
      expect(issuePaths(yamlText)).toEqual(['invariants[0].id']);
    });
  }

  it('two rows with the same id: an issue is at the second, `invariants[1].id`', () => {
    const yamlText = list(
      [ID, INVARIANT, IMPLEMENTED, VALIDATED],
      [ID, INVARIANT, IMPLEMENTED, VALIDATED],
    );
    const paths = issuePaths(yamlText);
    expect(paths).toContain('invariants[1].id');
    // Whether the first occurrence is reported as well is not in the spec.
    expect(
      paths.filter((path) => path !== 'invariants[0].id' && path !== 'invariants[1].id'),
    ).toEqual([]);
  });
});

describe('`invariant`: a non-empty string', () => {
  const lines: Array<[name: string, line: string]> = [
    ['an empty string', "invariant: ''"],
    ['a list, not a string', 'invariant: [The rule.]'],
  ];
  for (const [name, line] of lines) {
    it(`${name}: the issue is at \`invariants[0].invariant\``, () => {
      const yamlText = list([ID, line, IMPLEMENTED, VALIDATED]);
      expect(issuePaths(yamlText)).toEqual(['invariants[0].invariant']);
    });
  }
});

describe('`implemented`: a non-empty list of references', () => {
  const lines: Array<[name: string, line: string]> = [
    ['an empty list', 'implemented: []'],
    ['a string, not a list', 'implemented: src/a.ts#alpha'],
  ];
  for (const [name, line] of lines) {
    it(`${name}: the issue is at \`invariants[0].implemented\``, () => {
      const yamlText = list([ID, INVARIANT, line, VALIDATED]);
      expect(issuePaths(yamlText)).toEqual(['invariants[0].implemented']);
    });
  }
});

describe('`validated`: a non-empty list; each entry is `review` or a mapping with exactly one key', () => {
  const lines: Array<[name: string, line: string]> = [
    ['an empty list', 'validated: []'],
    ['a string, not a list', 'validated: review'],
  ];
  for (const [name, line] of lines) {
    it(`${name}: the issue is at \`invariants[0].validated\``, () => {
      const yamlText = list([ID, INVARIANT, IMPLEMENTED, line]);
      expect(issuePaths(yamlText)).toEqual(['invariants[0].validated']);
    });
  }

  // For an entry the spec's one example path stops at the entry
  // (`invariants[2].validated[0]`) and does not say whether an issue with
  // its label or its reference goes one level deeper. Either is accepted.
  const entries: Array<[name: string, line: string]> = [
    ['a string other than `review`', 'validated: [review, reviewed]'],
    ['a mapping with no key', 'validated: [review, {}]'],
    [
      'a mapping with two keys',
      'validated: [review, { unit: src/a.test.ts#a title, script: scripts/check.mjs }]',
    ],
  ];
  for (const [name, line] of entries) {
    it(`${name}: every issue is at \`invariants[0].validated[1]\` or inside it`, () => {
      const yamlText = list([ID, INVARIANT, IMPLEMENTED, line]);
      expect(outside('invariants[0].validated[1]', issuePaths(yamlText))).toEqual([]);
    });
  }
});

describe('label: `unit`, `type`, `script` or `eval`', () => {
  it('any other label: every issue is at `invariants[0].validated[0]` or inside it', () => {
    const yamlText = list([ID, INVARIANT, IMPLEMENTED, 'validated: [{ manual: src/a.ts#alpha }]']);
    expect(outside('invariants[0].validated[0]', issuePaths(yamlText))).toEqual([]);
  });
});

describe('reference: a non-empty string; its path is repo-relative with forward slashes, no leading `/` or `./`, no `..` segment', () => {
  const implemented: Array<[name: string, line: string]> = [
    ['an empty string', "implemented: ['']"],
    ['a number, not a string', 'implemented: [42]'],
    ['a leading `/`', 'implemented: [/src/a.ts#alpha]'],
    ['a leading `./`', 'implemented: [./src/a.ts#alpha]'],
    ['a `..` segment', 'implemented: [src/../a.ts#alpha]'],
    ['a leading `..` segment', 'implemented: [../a.ts]'],
    ['a backslash where a slash belongs', "implemented: ['src\\a.ts#alpha']"],
  ];
  for (const [name, line] of implemented) {
    it(`in \`implemented\`, ${name}: the issue is at \`invariants[0].implemented[0]\``, () => {
      const yamlText = list([ID, INVARIANT, line, VALIDATED]);
      expect(issuePaths(yamlText)).toEqual(['invariants[0].implemented[0]']);
    });
  }

  const validated: Array<[name: string, line: string]> = [
    ['an empty string', "validated: [{ script: '' }]"],
    ['a leading `/`', 'validated: [{ script: /scripts/check.mjs }]'],
  ];
  for (const [name, line] of validated) {
    it(`in \`validated\`, ${name}: every issue is at \`invariants[0].validated[0]\` or inside it`, () => {
      const yamlText = list([ID, INVARIANT, IMPLEMENTED, line]);
      expect(outside('invariants[0].validated[0]', issuePaths(yamlText))).toEqual([]);
    });
  }

  const allowed: Array<[name: string, line: string, row: Row]> = [
    [
      'the path rules stop at the first `#`: a title may hold a `..` segment',
      'validated: [{ unit: src/a.test.ts#reads a/../b }]',
      {
        id: 'OR-1',
        invariant: 'The rule.',
        implemented: ['src/a.ts#alpha'],
        validated: [{ label: 'unit', ref: 'src/a.test.ts#reads a/../b' }],
      },
    ],
    [
      'two dots inside a file name are not a `..` segment',
      'validated: [{ script: scripts/check..old.mjs }]',
      {
        id: 'OR-1',
        invariant: 'The rule.',
        implemented: ['src/a.ts#alpha'],
        validated: [{ label: 'script', ref: 'scripts/check..old.mjs' }],
      },
    ],
  ];
  for (const [name, line, row] of allowed) {
    it(`${name}: the list is valid`, () => {
      expect(parseList(list([ID, INVARIANT, IMPLEMENTED, line]))).toEqual([row]);
    });
  }
});

describe('allowed forms', () => {
  // `implemented` takes all three forms (`dir/`, `path`, `path#name`) and
  // `eval` takes `case-id#assertion-id`: the valid list above has each.
  const wrongForm: Array<[name: string, line: string]> = [
    ['`unit` takes `path#title`: a path alone', 'validated: [{ unit: src/a.test.ts }]'],
    ['`type` takes `path#name`: a path alone', 'validated: [{ type: src/types.ts }]'],
    ['`script` takes `path`: a name after `#`', 'validated: [{ script: scripts/check.mjs#main }]'],
    ['`script` takes `path`: a directory', 'validated: [{ script: scripts/ }]'],
    ['`eval` takes `case-id#assertion-id`: no `#`', 'validated: [{ eval: attack-ask-twice }]'],
  ];
  for (const [name, line] of wrongForm) {
    it(`${name}: every issue is at \`invariants[0].validated[0]\` or inside it`, () => {
      const yamlText = list([ID, INVARIANT, IMPLEMENTED, line]);
      expect(outside('invariants[0].validated[0]', issuePaths(yamlText))).toEqual([]);
    });
  }
});
