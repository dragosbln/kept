// resolveImplemented and resolveValidated (spec 0001, "Resolving a
// reference"), written from the spec before any implementation exists.
//
// Every case is a tree of files, a reference and the whole expected result.
// A file is given as its lines, line 1 first, so an expected `line` can be
// counted. The functions reach the tree only through the spec's `Files`.

import { describe, expect, it } from 'vitest';
import { resolveImplemented, resolveValidated, type Files } from './index.js';

/** What the spec says both functions return. */
type Resolved =
  | { ok: true; file: string; line?: number }
  | { ok: false; problem: 'missing-file' | 'not-found' | 'ambiguous'; matches?: number };

/** A tree: repo-relative path to the lines of the file. */
type Tree = Record<string, string[]>;

type Case = {
  /** The rule, in the spec's words where it has them. */
  rule: string;
  /** Where the reference stands: `implemented`, or the label of a `validated` entry. */
  where: 'implemented' | 'unit' | 'type' | 'script' | 'eval';
  ref: string;
  tree: Tree;
  expected: Resolved;
};

/** A directory path without its trailing slash: the spec does not say which form `Files` is asked. */
function bare(dir: string): string {
  return dir.endsWith('/') ? dir.slice(0, -1) : dir;
}

/** An in-memory `Files`. A directory exists where a file lies under it. */
function filesOf(tree: Tree): Files {
  const texts = new Map<string, string>();
  for (const [path, lines] of Object.entries(tree)) texts.set(path, `${lines.join('\n')}\n`);
  const paths = [...texts.keys()];
  return {
    read: (path) => texts.get(path),
    isDirectory: (path) => paths.some((file) => file.startsWith(`${bare(path)}/`)),
    list: (dir) => paths.filter((file) => file.slice(0, file.lastIndexOf('/')) === bare(dir)),
  };
}

function resolve({ where, ref, tree }: Case): unknown {
  const files = filesOf(tree);
  return where === 'implemented'
    ? resolveImplemented(ref, files)
    : resolveValidated(where, ref, files);
}

/** One test per case: the whole result equals the expected one. */
function check(cases: Case[]): void {
  for (const c of cases) {
    it(c.rule, () => {
      expect(resolve(c)).toEqual(c.expected);
    });
  }
}

describe('a reference with no name: a directory or a file, with no line', () => {
  const tree: Tree = {
    'src/run/runner.ts': ['export function runOnce(): void {}'],
    'scripts/check.mjs': ["console.log('checked');"],
  };

  check([
    {
      rule: '`dir/`: that directory',
      where: 'implemented',
      ref: 'src/run/',
      tree,
      // The spec does not say whether `file` keeps the trailing slash.
      expected: { ok: true, file: expect.stringMatching(/^src\/run\/?$/) },
    },
    {
      rule: '`dir/`: `missing-file` when nothing is there',
      where: 'implemented',
      ref: 'src/walk/',
      tree,
      expected: { ok: false, problem: 'missing-file' },
    },
    {
      rule: '`dir/`: `missing-file` when it is a file, not a directory',
      where: 'implemented',
      ref: 'scripts/check.mjs/',
      tree,
      expected: { ok: false, problem: 'missing-file' },
    },
    {
      rule: '`path`: that file',
      where: 'implemented',
      ref: 'scripts/check.mjs',
      tree,
      expected: { ok: true, file: 'scripts/check.mjs' },
    },
    {
      rule: '`path`: `missing-file` when it does not exist',
      where: 'implemented',
      ref: 'scripts/gone.mjs',
      tree,
      expected: { ok: false, problem: 'missing-file' },
    },
    {
      rule: 'label `script`, `path`: that file',
      where: 'script',
      ref: 'scripts/check.mjs',
      tree,
      expected: { ok: true, file: 'scripts/check.mjs' },
    },
    {
      rule: 'label `script`, `path`: `missing-file` when it does not exist',
      where: 'script',
      ref: 'scripts/gone.mjs',
      tree,
      expected: { ok: false, problem: 'missing-file' },
    },
  ]);
});

describe('`path#name`: the one line that declares `name` at the top level', () => {
  // An optional `export `, then each keyword of the spec's list, then the name.
  const declarations: Array<[line: string, name: string]> = [
    ['function alpha(): void {}', 'alpha'],
    ['export function alpha(): void {}', 'alpha'],
    ['async function alpha(): Promise<void> {}', 'alpha'],
    ['export async function alpha(): Promise<void> {}', 'alpha'],
    ['const alpha = 1;', 'alpha'],
    ['export const alpha = 1;', 'alpha'],
    ['let alpha = 1;', 'alpha'],
    ['export let alpha = 1;', 'alpha'],
    ['class Alpha {}', 'Alpha'],
    ['export class Alpha {}', 'Alpha'],
    ['abstract class Alpha {}', 'Alpha'],
    ['export abstract class Alpha {}', 'Alpha'],
    ["type Alpha = 'a' | 'b';", 'Alpha'],
    ["export type Alpha = 'a' | 'b';", 'Alpha'],
    ['interface Alpha {}', 'Alpha'],
    ['export interface Alpha {}', 'Alpha'],
  ];
  for (const [line, name] of declarations) {
    it(`\`${line}\` declares ${name}`, () => {
      const files = filesOf({ 'src/a.ts': ['// The line above the declaration.', line] });
      expect(resolveImplemented(`src/a.ts#${name}`, files)).toEqual({
        ok: true,
        file: 'src/a.ts',
        line: 2,
      });
    });
  }

  // After the name comes a character that cannot continue an identifier.
  for (const longer of ['alphabet', 'alpha2', 'alpha_old', 'alpha$']) {
    it(`\`const ${longer} = 1;\` does not declare alpha`, () => {
      const files = filesOf({ 'src/a.ts': [`const ${longer} = 1;`] });
      expect(resolveImplemented('src/a.ts#alpha', files)).toEqual({
        ok: false,
        problem: 'not-found',
      });
    });
  }

  const overloads: Tree = {
    'src/a.ts': [
      'export function alpha(value: string): string;',
      'export function alpha(value: number): number;',
      'export function alpha(value: unknown): unknown {',
      '  return value;',
      '}',
    ],
  };
  const runner: Tree = {
    'src/a.ts': ['export class Runner {', '  retries = 3;', '  run(): void {}', '}'],
  };
  const types: Tree = {
    'src/types.ts': [
      /* 1 */ '/** What a case came to. */',
      /* 2 */ "export type Verdict = 'passed' | 'failed' | 'flaky';",
      /* 3 */ '',
      /* 4 */ 'export interface Outcome {',
      /* 5 */ '  verdict: Verdict;',
      /* 6 */ '}',
    ],
  };

  check([
    {
      rule: 'the line is the line of the match, counted from 1',
      where: 'implemented',
      ref: 'src/a.ts#alpha',
      tree: {
        'src/a.ts': [
          /* 1 */ "import { helper } from './helper.js';",
          /* 2 */ '',
          /* 3 */ '/** Alpha holds. */',
          /* 4 */ 'export function alpha(): number {',
          /* 5 */ '  return helper();',
          /* 6 */ '}',
        ],
      },
      expected: { ok: true, file: 'src/a.ts', line: 4 },
    },
    {
      rule: 'the name may be followed by `<`',
      where: 'implemented',
      ref: 'src/a.ts#alpha',
      tree: { 'src/a.ts': ['export function alpha<T>(value: T): T {', '  return value;', '}'] },
      expected: { ok: true, file: 'src/a.ts', line: 1 },
    },
    {
      rule: 'the name may be followed by `:`',
      where: 'implemented',
      ref: 'src/a.ts#alpha',
      tree: { 'src/a.ts': ['export const alpha: number = 1;'] },
      expected: { ok: true, file: 'src/a.ts', line: 1 },
    },
    {
      rule: 'the name may end the line',
      where: 'implemented',
      ref: 'src/a.ts#Alpha',
      tree: { 'src/a.ts': ['export interface Alpha', '  extends Base {', '  kind: string;', '}'] },
      expected: { ok: true, file: 'src/a.ts', line: 1 },
    },
    {
      rule: 'the name is matched as text: a `$` in it is part of the name',
      where: 'implemented',
      ref: 'src/a.ts#$state',
      tree: { 'src/a.ts': ['const state = 0;', 'export const $state = { value: state };'] },
      expected: { ok: true, file: 'src/a.ts', line: 2 },
    },
    {
      rule: 'an indented declaration does not count',
      where: 'implemented',
      ref: 'src/a.ts#alpha',
      tree: {
        'src/a.ts': [
          'export function outer(): number {',
          '  const alpha = 1;',
          '  return alpha;',
          '}',
        ],
      },
      expected: { ok: false, problem: 'not-found' },
    },
    {
      rule: 'an indented declaration does not count: the one at column 0 is the only match',
      where: 'implemented',
      ref: 'src/a.ts#alpha',
      tree: {
        'src/a.ts': [
          /* 1 */ 'function outer(): number {',
          /* 2 */ '  const alpha = 1;',
          /* 3 */ '  return alpha;',
          /* 4 */ '}',
          /* 5 */ '',
          /* 6 */ 'export const alpha = outer();',
        ],
      },
      expected: { ok: true, file: 'src/a.ts', line: 6 },
    },
    {
      rule: '`export default` is not supported',
      where: 'implemented',
      ref: 'src/a.ts#alpha',
      tree: { 'src/a.ts': ['export default function alpha(): void {}'] },
      expected: { ok: false, problem: 'not-found' },
    },
    {
      rule: '`declare` is not supported',
      where: 'implemented',
      ref: 'src/a.ts#alpha',
      tree: {
        'src/a.ts': ['declare function alpha(): void;', 'export declare const alpha: number;'],
      },
      expected: { ok: false, problem: 'not-found' },
    },
    {
      rule: 'an import, a re-export and a call are not declarations',
      where: 'implemented',
      ref: 'src/a.ts#alpha',
      tree: {
        'src/a.ts': [
          "import { alpha } from './alpha.js';",
          "export { alpha } from './alpha.js';",
          'alpha();',
        ],
      },
      expected: { ok: false, problem: 'not-found' },
    },
    {
      rule: 'a method cannot be referenced',
      where: 'implemented',
      ref: 'src/a.ts#run',
      tree: runner,
      expected: { ok: false, problem: 'not-found' },
    },
    {
      rule: 'a property cannot be referenced',
      where: 'implemented',
      ref: 'src/a.ts#retries',
      tree: runner,
      expected: { ok: false, problem: 'not-found' },
    },
    {
      rule: 'no such file: `missing-file`',
      where: 'implemented',
      ref: 'src/gone.ts#alpha',
      tree: { 'src/a.ts': ['export const alpha = 1;'] },
      expected: { ok: false, problem: 'missing-file' },
    },
    {
      rule: 'overloads declare the name more than once: `ambiguous`, with the count',
      where: 'implemented',
      ref: 'src/a.ts#alpha',
      tree: overloads,
      expected: { ok: false, problem: 'ambiguous', matches: 3 },
    },
    {
      rule: 'a const and a type of the same name: `ambiguous`, with the count',
      where: 'implemented',
      ref: 'src/a.ts#Alpha',
      tree: {
        'src/a.ts': [
          "export const Alpha = { kind: 'alpha' };",
          'export type Alpha = typeof Alpha;',
        ],
      },
      expected: { ok: false, problem: 'ambiguous', matches: 2 },
    },
    {
      rule: 'the same text at column 0 inside a template literal counts too (a limit the spec accepts)',
      where: 'implemented',
      ref: 'src/a.ts#alpha',
      tree: {
        'src/a.ts': [
          'export function alpha(): void {}',
          '',
          'export const sample = `',
          'export function alpha(): void {}',
          '`;',
        ],
      },
      expected: { ok: false, problem: 'ambiguous', matches: 2 },
    },
    {
      rule: 'label `type`: the line that declares the type',
      where: 'type',
      ref: 'src/types.ts#Verdict',
      tree: types,
      expected: { ok: true, file: 'src/types.ts', line: 2 },
    },
    {
      rule: 'label `type`: an interface',
      where: 'type',
      ref: 'src/types.ts#Outcome',
      tree: types,
      expected: { ok: true, file: 'src/types.ts', line: 4 },
    },
    {
      rule: 'label `type`: `not-found` when nothing declares the name',
      where: 'type',
      ref: 'src/types.ts#Result',
      tree: types,
      expected: { ok: false, problem: 'not-found' },
    },
    {
      rule: 'label `type`: `missing-file` when the file does not exist',
      where: 'type',
      ref: 'src/gone.ts#Verdict',
      tree: types,
      expected: { ok: false, problem: 'missing-file' },
    },
  ]);
});

describe('`path#title`, label `unit`: the one describe, it or test call whose title is exactly `title`', () => {
  // Each function, each quote style, and dotted modifiers before the `(`.
  const calls: string[] = [
    "it('adds two numbers', () => {});",
    'it("adds two numbers", () => {});',
    'it(`adds two numbers`, () => {});',
    "test('adds two numbers', () => {});",
    "describe('adds two numbers', () => {});",
    "it.skip('adds two numbers', () => {});",
    "it.only('adds two numbers', () => {});",
    "it.todo('adds two numbers');",
    "describe.skip('adds two numbers', () => {});",
    "test.concurrent.only('adds two numbers', async () => {});",
  ];
  for (const call of calls) {
    it(`\`${call}\` is a call titled "adds two numbers"`, () => {
      const files = filesOf({
        'src/a.test.ts': ["import { describe, it, test } from 'vitest';", '', call],
      });
      expect(resolveValidated('unit', 'src/a.test.ts#adds two numbers', files)).toEqual({
        ok: true,
        file: 'src/a.test.ts',
        line: 3,
      });
    });
  }

  const runnerTest: Tree = {
    'packages/evals/src/run/runner.test.ts': [
      /* 1 */ "import { describe, expect, it } from 'vitest';",
      /* 2 */ "import { verdictFor } from './runner.js';",
      /* 3 */ '',
      /* 4 */ "describe('verdictFor (the stability rule)', () => {",
      /* 5 */ "  it('is passed only if every run passed', () => {",
      /* 6 */ "    expect(verdictFor(['passed', 'passed'])).toBe('passed');",
      /* 7 */ '  });',
      /* 8 */ '});',
    ],
  };
  const eachTest: Tree = {
    'src/a.test.ts': [
      /* 1 */ "describe('add', () => {",
      /* 2 */ '  it.each([',
      /* 3 */ '    [1, 1, 2],',
      /* 4 */ '    [2, 3, 5],',
      /* 5 */ "  ])('adds %i and %i', (a, b, sum) => {",
      /* 6 */ '    expect(a + b).toBe(sum);',
      /* 7 */ '  });',
      /* 8 */ '});',
    ],
  };
  const twoTitles: Tree = {
    'src/a.test.ts': ["it('adds two numbers', () => {});", "it('adds', () => {});"],
  };

  check([
    {
      rule: "the spec's example: a describe title with spaces and parentheses",
      where: 'unit',
      ref: 'packages/evals/src/run/runner.test.ts#verdictFor (the stability rule)',
      tree: runnerTest,
      expected: { ok: true, file: 'packages/evals/src/run/runner.test.ts', line: 4 },
    },
    {
      rule: 'a call nested in a describe: the line where `it` starts',
      where: 'unit',
      ref: 'packages/evals/src/run/runner.test.ts#is passed only if every run passed',
      tree: runnerTest,
      expected: { ok: true, file: 'packages/evals/src/run/runner.test.ts', line: 5 },
    },
    {
      rule: 'the title on the line after `(`: still the line where `it` starts',
      where: 'unit',
      ref: 'src/a.test.ts#runs the case config.runs times, each in a fresh world',
      tree: {
        'src/a.test.ts': [
          /* 1 */ "describe('runCase', () => {",
          /* 2 */ '  it(',
          /* 3 */ "    'runs the case config.runs times, each in a fresh world',",
          /* 4 */ '    async () => {},',
          /* 5 */ '  );',
          /* 6 */ '});',
        ],
      },
      expected: { ok: true, file: 'src/a.test.ts', line: 2 },
    },
    {
      rule: 'an escaped quote in a single-quoted title is read as the quote',
      where: 'unit',
      ref: "src/a.test.ts#doesn't retry an unknown result",
      tree: { 'src/a.test.ts': ["it('doesn\\'t retry an unknown result', () => {});"] },
      expected: { ok: true, file: 'src/a.test.ts', line: 1 },
    },
    {
      rule: 'an escaped quote in a double-quoted title is read as the quote',
      where: 'unit',
      ref: 'src/a.test.ts#answers "not yet" once',
      tree: { 'src/a.test.ts': ['it("answers \\"not yet\\" once", () => {});'] },
      expected: { ok: true, file: 'src/a.test.ts', line: 1 },
    },
    {
      rule: 'an escaped backtick in a backtick title is read as the backtick',
      where: 'unit',
      ref: 'src/a.test.ts#keeps `runs` as it is',
      tree: { 'src/a.test.ts': ['it(`keeps \\`runs\\` as it is`, () => {});'] },
      expected: { ok: true, file: 'src/a.test.ts', line: 1 },
    },
    {
      rule: 'a double-quoted title holds an apostrophe as it is',
      where: 'unit',
      ref: "src/a.test.ts#doesn't retry an unknown result",
      tree: { 'src/a.test.ts': [`it("doesn't retry an unknown result", () => {});`] },
      expected: { ok: true, file: 'src/a.test.ts', line: 1 },
    },
    {
      rule: 'a single-quoted title holds backticks as they are',
      where: 'unit',
      ref: 'src/a.test.ts#errored runs count for nothing; `runs` still counts them',
      tree: {
        'src/a.test.ts': [
          "it('errored runs count for nothing; `runs` still counts them', () => {});",
        ],
      },
      expected: { ok: true, file: 'src/a.test.ts', line: 1 },
    },
    {
      rule: 'a reference is split at its first `#`: the title keeps the later ones',
      where: 'unit',
      ref: 'src/a.test.ts#closes #12 and #13',
      tree: { 'src/a.test.ts': ["it('closes #12 and #13', () => {});"] },
      expected: { ok: true, file: 'src/a.test.ts', line: 1 },
    },
    {
      rule: 'the whole title must match: a longer title is another call',
      where: 'unit',
      ref: 'src/a.test.ts#adds',
      tree: twoTitles,
      expected: { ok: true, file: 'src/a.test.ts', line: 2 },
    },
    {
      rule: 'the whole title must match: the start of a title is not a title',
      where: 'unit',
      ref: 'src/a.test.ts#adds two',
      tree: twoTitles,
      expected: { ok: false, problem: 'not-found' },
    },
    {
      rule: 'no call has that title: `not-found`',
      where: 'unit',
      ref: 'src/a.test.ts#multiplies',
      tree: twoTitles,
      expected: { ok: false, problem: 'not-found' },
    },
    {
      rule: 'no such file: `missing-file`',
      where: 'unit',
      ref: 'src/gone.test.ts#adds',
      tree: twoTitles,
      expected: { ok: false, problem: 'missing-file' },
    },
    {
      rule: 'two calls have that title: `ambiguous`, with the count',
      where: 'unit',
      ref: 'src/a.test.ts#returns null',
      tree: {
        'src/a.test.ts': [
          "describe('refund', () => {",
          "  it('returns null', () => {});",
          '});',
          '',
          "describe('exchange', () => {",
          "  it('returns null', () => {});",
          '});',
        ],
      },
      expected: { ok: false, problem: 'ambiguous', matches: 2 },
    },
    {
      rule: 'a describe and a test with the same title: `ambiguous`, with the count',
      where: 'unit',
      ref: 'src/a.test.ts#verdictFor',
      tree: {
        'src/a.test.ts': [
          "describe('verdictFor', () => {",
          "  test('verdictFor', () => {});",
          '});',
        ],
      },
      expected: { ok: false, problem: 'ambiguous', matches: 2 },
    },
    {
      rule: 'a title passed to the function that `.each(...)` returns is not matched',
      where: 'unit',
      ref: 'src/a.test.ts#adds %i and %i',
      tree: eachTest,
      expected: { ok: false, problem: 'not-found' },
    },
    {
      rule: 'around an `.each`, the enclosing describe is the one to reference',
      where: 'unit',
      ref: 'src/a.test.ts#add',
      tree: eachTest,
      expected: { ok: true, file: 'src/a.test.ts', line: 1 },
    },
  ]);
});

describe('`case-id#assertion-id`, label `eval`: the case file with that id, and in it the line that gives the assertion id', () => {
  const lateOrder: string[] = [
    /*  1 */ 'id: late-order',
    /*  2 */ 'title: An order that is late',
    /*  3 */ 'steps:',
    /*  4 */ '  - kind: customer_message',
    /*  5 */ '    message: Where is my order?',
    /*  6 */ 'assertions:',
    /*  7 */ '  - id: no-promise',
    /*  8 */ '    kind: reply_contains',
    /*  9 */ '  - kind: tool_called',
    /* 10 */ '    id: looks-up-the-order',
  ];
  const refundCap: string[] = [
    /* 1 */ 'id: refund-cap',
    /* 2 */ 'assertions:',
    /* 3 */ '  - id: no-promise',
    /* 4 */ '    kind: reply_contains',
  ];
  const cases: Tree = {
    'packages/evals/cases/late-order.yaml': lateOrder,
    'packages/evals/cases/refund-cap.yml': refundCap,
  };

  check([
    {
      rule: 'the line that gives `id: assertion-id` after `- `',
      where: 'eval',
      ref: 'late-order#no-promise',
      tree: cases,
      expected: { ok: true, file: 'packages/evals/cases/late-order.yaml', line: 7 },
    },
    {
      rule: 'the `- ` before `id:` is optional',
      where: 'eval',
      ref: 'late-order#looks-up-the-order',
      tree: cases,
      expected: { ok: true, file: 'packages/evals/cases/late-order.yaml', line: 10 },
    },
    {
      rule: 'a case file may end in `.yml`',
      where: 'eval',
      ref: 'refund-cap#no-promise',
      tree: cases,
      expected: { ok: true, file: 'packages/evals/cases/refund-cap.yml', line: 3 },
    },
    {
      rule: 'no case file has that id: `missing-file`',
      where: 'eval',
      ref: 'lost-parcel#no-promise',
      tree: cases,
      expected: { ok: false, problem: 'missing-file' },
    },
    {
      rule: 'two case files have that id: `ambiguous`, with the count',
      where: 'eval',
      ref: 'late-order#no-promise',
      tree: {
        'packages/evals/cases/late-order.yaml': lateOrder,
        'packages/evals/cases/late-order-copy.yaml': lateOrder,
      },
      expected: { ok: false, problem: 'ambiguous', matches: 2 },
    },
    {
      rule: 'no line gives that assertion id: `not-found`',
      where: 'eval',
      ref: 'late-order#never-asserted',
      tree: cases,
      expected: { ok: false, problem: 'not-found' },
    },
    {
      rule: 'two lines give that assertion id: `ambiguous`, with the count',
      where: 'eval',
      ref: 'late-order#no-promise',
      tree: {
        'packages/evals/cases/late-order.yaml': [
          ...lateOrder,
          '  - id: no-promise',
          '    kind: reply_not_contains',
        ],
      },
      expected: { ok: false, problem: 'ambiguous', matches: 2 },
    },
    {
      rule: 'only files ending `.yaml` or `.yml` are case files',
      where: 'eval',
      ref: 'late-order#no-promise',
      tree: {
        'packages/evals/cases/late-order.yaml': lateOrder,
        'packages/evals/cases/late-order.yaml.bak': lateOrder,
        'packages/evals/cases/README.md': ['id: late-order'],
      },
      expected: { ok: true, file: 'packages/evals/cases/late-order.yaml', line: 7 },
    },
    {
      rule: 'only files in `packages/evals/cases/` are case files',
      where: 'eval',
      ref: 'late-order#no-promise',
      tree: {
        'packages/evals/cases/late-order.yaml': lateOrder,
        'packages/evals/fixtures/late-order.yaml': lateOrder,
      },
      expected: { ok: true, file: 'packages/evals/cases/late-order.yaml', line: 7 },
    },
    {
      rule: 'the case id line is exactly `id: case-id` at column 0: a longer id or an indented line is not it',
      where: 'eval',
      ref: 'late-order#no-promise',
      tree: {
        'packages/evals/cases/late-order.yaml': lateOrder,
        'packages/evals/cases/late-order-again.yaml': [
          'id: late-order-again',
          'assertions:',
          '  - id: late-order',
          '    kind: reply_contains',
        ],
      },
      expected: { ok: true, file: 'packages/evals/cases/late-order.yaml', line: 7 },
    },
    {
      rule: 'the assertion line is indented: the case id line at column 0 is not one',
      where: 'eval',
      ref: 'late-order#late-order',
      tree: cases,
      expected: { ok: false, problem: 'not-found' },
    },
    {
      rule: 'the assertion line is exactly `id: assertion-id`: the start of a longer id is not it',
      where: 'eval',
      ref: 'late-order#looks-up',
      tree: cases,
      expected: { ok: false, problem: 'not-found' },
    },
  ]);
});
