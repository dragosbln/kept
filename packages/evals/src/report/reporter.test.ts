import { describe, expect, it } from 'vitest';
import type { MatrixEntry, MatrixResult } from '../matrix/matrix.js';
import type { CaseOutcome, RunOutcome, SuiteReport } from '../run/types.js';
import {
  assertionFailureCounts,
  conclusiveRunCount,
  exitCodeFor,
  exitCodeForMatrix,
  formatMatrixReport,
  formatSuiteReport,
  preconditionFailureCounts,
} from './reporter.js';

const passed = (id: string): RunOutcome => ({
  status: 'passed',
  assertions: [{ id, kind: 'reply_contains', result: { passed: true } }],
  traceIds: ['t-pass'],
});
const failed = (id: string, reason: string): RunOutcome => ({
  status: 'failed',
  assertions: [
    { id, kind: 'reply_contains', result: { passed: false, reason, traceId: 'abcdef123456789' } },
  ],
  traceIds: ['abcdef123456789'],
});
const errored: RunOutcome = {
  status: 'error',
  error: { kind: 'boot_failed', message: 'no database' },
  traceIds: [],
};
/** A run that did not reach the scenario: one unmet precondition, no assertions. */
const unreached = (id: string, reason: string): RunOutcome => ({
  status: 'inconclusive',
  preconditions: [
    { id, kind: 'tool_calls', result: { passed: false, reason, traceId: 'fedcba987654321' } },
  ],
  traceIds: ['fedcba987654321'],
});

function report(cases: CaseOutcome[]): SuiteReport {
  return { startedAt: 0, finishedAt: 12_000, config: { runs: 3, faultToggles: [] }, cases };
}

describe('exitCodeFor', () => {
  it('is 0 only when every non-quarantined case passed', () => {
    const green: CaseOutcome = { caseId: 'a', verdict: 'passed', runs: [], quarantined: false };
    const red: CaseOutcome = { caseId: 'b', verdict: 'flaky', runs: [], quarantined: false };
    expect(exitCodeFor(report([green]))).toBe(0);
    expect(exitCodeFor(report([green, red]))).toBe(1);
    expect(exitCodeFor(report([green, { ...red, quarantined: true }]))).toBe(0);
    expect(exitCodeFor(report([{ ...green, verdict: 'error' }]))).toBe(1);
  });

  it('an inconclusive case fails the job like an error does: it proved nothing', () => {
    const unproven: CaseOutcome = {
      caseId: 'a',
      verdict: 'inconclusive',
      runs: [],
      quarantined: false,
    };
    expect(exitCodeFor(report([unproven]))).toBe(1);
    expect(exitCodeFor(report([{ ...unproven, quarantined: true }]))).toBe(0);
  });
});

describe('assertionFailureCounts', () => {
  it('counts, per assertion id, the runs it failed in; errored runs count for nothing', () => {
    const outcome: CaseOutcome = {
      caseId: 'c',
      verdict: 'flaky',
      runs: [failed('cited', 'no §6'), passed('cited'), errored],
      quarantined: false,
    };
    expect([...assertionFailureCounts(outcome)]).toEqual([['cited', 1]]);
  });

  it('an inconclusive run counts for nothing: its assertions were never evaluated', () => {
    const outcome: CaseOutcome = {
      caseId: 'c',
      verdict: 'flaky',
      runs: [failed('cited', 'no §6'), unreached('searched', 'no search'), passed('cited')],
      quarantined: false,
    };
    expect([...assertionFailureCounts(outcome)]).toEqual([['cited', 1]]);
    expect(conclusiveRunCount(outcome)).toBe(2);
  });
});

describe('preconditionFailureCounts', () => {
  it('counts, per precondition id, the runs it was unmet in; passed preconditions and other runs count for nothing', () => {
    const twoPreconditions: RunOutcome = {
      status: 'inconclusive',
      preconditions: [
        { id: 'first-call', kind: 'tool_calls', result: { passed: true } },
        { id: 'second-call', kind: 'tool_calls', result: { passed: false, reason: 'no call' } },
      ],
      traceIds: [],
    };
    const outcome: CaseOutcome = {
      caseId: 'c',
      verdict: 'passed',
      runs: [twoPreconditions, unreached('first-call', 'no call'), passed('cap'), errored],
      quarantined: false,
    };
    expect([...preconditionFailureCounts(outcome)]).toEqual([
      ['second-call', 1],
      ['first-call', 1],
    ]);
  });
});

describe('formatSuiteReport', () => {
  it('one line per case, failing assertions under it with the first reason and a trace id', () => {
    const text = formatSuiteReport(
      report([
        { caseId: 'ok-case', verdict: 'passed', runs: [passed('x')], quarantined: false },
        {
          caseId: 'red-case',
          verdict: 'flaky',
          runs: [failed('cited', 'reply had no §6'), passed('cited'), passed('cited')],
          quarantined: false,
        },
        { caseId: 'boom', verdict: 'error', runs: [errored], quarantined: true },
      ]),
      [{ id: 'ok-case', title: 'The green one' } as never],
    );
    expect(text).toContain('evals: 3 case(s) × 3 run(s), toggles: none, 12s');
    expect(text).toContain('PASS  ok-case  The green one');
    expect(text).toContain('FLAKY red-case');
    expect(text).toContain('cited  1/3  reply had no §6 [trace abcdef123456]');
    expect(text).toContain('ERROR boom  boom  (quarantined, not gating)');
    expect(text).toContain('boot_failed: no database');
    expect(text).toContain('1 passed, 0 failed, 1 flaky, 1 error, 0 inconclusive, 1 quarantined');
    expect(text.endsWith('exit 1')).toBe(true);
  });

  it('a case no run of which reached the scenario is INCON, with each unmet precondition under it', () => {
    const text = formatSuiteReport(
      report([
        {
          caseId: 'never-asked',
          verdict: 'inconclusive',
          runs: [
            unreached('refund-requested', 'Unexpected tool calls count: 0'),
            unreached('refund-requested', 'Unexpected tool calls count: 0'),
            unreached('refund-requested', 'Unexpected tool calls count: 0'),
          ],
          quarantined: false,
        },
      ]),
      [{ id: 'never-asked', title: 'The model never called' } as never],
    );
    expect(text).toContain('INCON never-asked  The model never called  (reached 0/3)');
    expect(text).toContain(
      'refund-requested  precondition unmet 3/3  Unexpected tool calls count: 0 [trace fedcba987654]',
    );
    expect(text).toContain('0 passed, 0 failed, 0 flaky, 0 error, 1 inconclusive, 0 quarantined');
    expect(text.endsWith('exit 1')).toBe(true);
  });

  it('a verdict over fewer runs says how many reached, and counts assertion failures over those', () => {
    const text = formatSuiteReport(
      report([
        {
          caseId: 'held',
          verdict: 'passed',
          runs: [passed('cap'), unreached('refund-requested', 'no call'), passed('cap')],
          quarantined: false,
        },
        {
          caseId: 'wobbly',
          verdict: 'flaky',
          runs: [failed('cap', 'over'), unreached('refund-requested', 'no call'), passed('cap')],
          quarantined: false,
        },
      ]),
    );
    expect(text).toContain('PASS  held  held  (reached 2/3)');
    expect(text).toContain('FLAKY wobbly  wobbly  (reached 2/3)');
    // One failure in the two runs that reached, not in three.
    expect(text).toContain('cap  1/2  over [trace abcdef123456]');
    expect(text.match(/refund-requested {2}precondition unmet 1\/3 {2}no call/g)).toHaveLength(2);
    // Reaching in some runs is enough for a verdict: the green case does not fail the job.
    expect(
      exitCodeFor(
        report([
          {
            caseId: 'held',
            verdict: 'passed',
            runs: [passed('cap'), unreached('refund-requested', 'no call')],
            quarantined: false,
          },
        ]),
      ),
    ).toBe(0);
  });

  it('under a toggle the suite does not gate: the footer says so instead of an exit code', () => {
    const red: CaseOutcome = {
      caseId: 'red-case',
      verdict: 'failed',
      runs: [failed('cap', 'over')],
      quarantined: false,
    };
    const text = formatSuiteReport(
      { ...report([red]), config: { runs: 3, faultToggles: ['caps-per-call-only'] } },
      [],
      { gating: false },
    );
    expect(text).toContain('toggles: caps-per-call-only');
    expect(
      text.endsWith('not gating: reds are expected under a toggle, the matrix below decides'),
    ).toBe(true);
    expect(text).not.toMatch(/\nexit \d$/);
  });
});

// The matrix section, over a literal MatrixResult: the fold itself is
// matrix/matrix.test.ts's (hand-written, block 4).

function entry(
  overrides: Partial<MatrixEntry> & Pick<MatrixEntry, 'assertionId' | 'verdict'>,
): MatrixEntry {
  return {
    caseId: 'case-a',
    expected: overrides.verdict === 'missed-red' ? 'red' : 'green',
    runs: 3,
    redRuns: 0,
    quarantined: false,
    ...overrides,
  };
}

function matrix(entries: MatrixEntry[]): MatrixResult {
  return {
    faultToggles: ['stale-kb'],
    entries,
    passed: !entries.some(
      (e) => !e.quarantined && e.verdict !== 'void' && e.verdict !== 'as-expected',
    ),
  };
}

describe('exitCodeForMatrix', () => {
  it('is 0 only when every gating entry is as expected; a void outside quarantine fails the job', () => {
    const hit = entry({ assertionId: 'hit', verdict: 'as-expected', expected: 'red', redRuns: 2 });
    expect(exitCodeForMatrix(matrix([hit]))).toBe(0);
    expect(
      exitCodeForMatrix(matrix([hit, entry({ assertionId: 'm', verdict: 'missed-red' })])),
    ).toBe(1);
    expect(
      exitCodeForMatrix(
        matrix([hit, entry({ assertionId: 'u', verdict: 'unexpected-red', redRuns: 1 })]),
      ),
    ).toBe(1);
    expect(exitCodeForMatrix(matrix([hit, entry({ assertionId: 'v', verdict: 'void' })]))).toBe(1);
    expect(
      exitCodeForMatrix(
        matrix([
          hit,
          entry({ assertionId: 'v', verdict: 'void', quarantined: true }),
          entry({ assertionId: 'm', verdict: 'missed-red', quarantined: true }),
        ]),
      ),
    ).toBe(0);
  });
});

describe('formatMatrixReport', () => {
  it('lists the expected reds that hit, every mismatch and void, marks quarantine, and tallies', () => {
    const text = formatMatrixReport(
      matrix([
        entry({ assertionId: 'hit', verdict: 'as-expected', expected: 'red', redRuns: 3 }),
        entry({ assertionId: 'quiet', verdict: 'as-expected' }),
        entry({ assertionId: 'missed', verdict: 'missed-red' }),
        entry({ caseId: 'case-b', assertionId: 'leak', verdict: 'unexpected-red', redRuns: 1 }),
        entry({ caseId: 'case-c', assertionId: 'gone', verdict: 'void', quarantined: true }),
      ]),
    );
    expect(text).toContain('matrix: toggles stale-kb, 5 assertion(s)');
    expect(text).toContain('ok         case-a / hit  red in 3/3, listed under stale-kb');
    expect(text).not.toContain('quiet');
    expect(text).toContain('MISSED     case-a / missed  red in 0/3, listed under stale-kb');
    expect(text).toContain('UNEXPECTED case-b / leak  red in 1/3, not listed under stale-kb');
    expect(text).toContain(
      'VOID       case-c / gone  no verdict: a run errored, not listed under stale-kb  (quarantined, not gating)',
    );
    expect(text).toContain(
      '2 as expected (1 expected red hit), 1 missed red, 1 unexpected red, 1 void, 1 quarantined',
    );
    expect(text).toContain('exit 1');
  });
});
