import { splitReference } from './resolve.js';
import type { RefReport, RefState, Walkthrough } from './types.js';

const PHRASE: Record<RefState, string> = {
  unchanged: 'unchanged',
  'changed-above': 'file changed above the definition',
  'changed-at-or-below': 'changed at or below the definition',
  changed: 'changed',
};

const REVIEW = '- validated, review: a person reads every change to the implementing code';

function isDirectory(report: RefReport): boolean {
  return report.label === undefined && splitReference(report.ref).path.endsWith('/');
}

function target(report: RefReport, options: { repo?: string; head?: string }): string {
  const quoted = `\`${report.ref}\``;
  if (report.file === undefined) return quoted;
  if (options.repo === undefined || options.head === undefined) {
    return report.line === undefined ? quoted : `${quoted} (${report.file}:${report.line})`;
  }
  const kind = isDirectory(report) ? 'tree' : 'blob';
  const anchor = report.line === undefined ? '' : `#L${report.line}`;
  return `[${quoted}](https://github.com/${options.repo}/${kind}/${options.head}/${report.file}${anchor})`;
}

function bullet(
  side: string,
  report: RefReport,
  options: { repo?: string; head?: string },
): string {
  if (report.problem !== undefined || report.state === undefined) {
    return `- ${side}: \`${report.ref}\`: problem: ${report.problem ?? 'not-found'}`;
  }
  let phrase = PHRASE[report.state];
  if (report.state === 'changed' && isDirectory(report)) {
    const count = report.changedFiles?.length ?? 0;
    phrase += ` (${count} ${count === 1 ? 'file' : 'files'})`;
  }
  return `- ${side}: ${target(report, options)}: ${phrase}`;
}

/**
 * The touched rows as markdown for a pull request. With a repo and a head
 * commit every reference links to that commit, so the link cannot drift;
 * without them it prints file:line.
 */
export function renderMarkdown(
  walkthrough: Walkthrough,
  options: { repo?: string; head?: string } = {},
): string {
  const sections: string[] = [];

  const rows = walkthrough.rows.filter((row) => row.touched);
  const rowBlocks = rows.map((row) =>
    [
      `### ${row.id}`,
      '',
      row.invariant.replace(/\s*\n\s*/g, ' ').trim(),
      '',
      ...row.implemented.map((report) => bullet('implemented', report, options)),
      ...row.validated.map((report) =>
        bullet(`validated, ${report.label ?? 'unit'}`, report, options),
      ),
      ...(row.needsReview ? [REVIEW] : []),
    ].join('\n'),
  );
  sections.push(
    ['## Invariants touched', '', rowBlocks.length > 0 ? rowBlocks.join('\n\n') : 'None.'].join(
      '\n',
    ),
  );

  const unlisted = walkthrough.unlisted.map((file) => `- \`${file}\``);
  sections.push(
    [
      '## Changed files with no listed invariant',
      '',
      unlisted.length > 0 ? unlisted.join('\n') : 'None.',
    ].join('\n'),
  );

  if (walkthrough.problems.length > 0) {
    const problems = walkthrough.problems.map(
      (problem) => `- ${problem.id} \`${problem.ref}\`: ${problem.problem}`,
    );
    sections.push(['## Problems', '', ...problems].join('\n'));
  }

  return `${sections.join('\n\n')}\n`;
}
