import { resolveImplemented, resolveValidated, splitReference } from './resolve.js';
import type {
  Changes,
  Files,
  Label,
  RefReport,
  RefState,
  Resolution,
  Row,
  RowReport,
  Walkthrough,
} from './types.js';

function touches(report: RefReport): boolean {
  return report.state === 'changed' || report.state === 'changed-at-or-below';
}

/**
 * What a diff did to one resolved reference. A named reference knows only
 * where its definition starts, not where it ends: a change at or below that
 * line may be inside it, a change above it cannot be.
 */
function stateOf(resolution: Resolution & { ok: true }, changes: Changes): RefState {
  const change = changes.files.get(resolution.file);
  if (resolution.line === undefined) return change === undefined ? 'unchanged' : 'changed';
  if (change === undefined) return 'unchanged';

  const line = resolution.line;
  const nothingLocated = change.ranges.length === 0 && change.deletionsAfter.length === 0;
  const reaches =
    change.ranges.some(([, end]) => end >= line) ||
    change.deletionsAfter.some((after) => after >= line);
  return change.added || nothingLocated || reaches ? 'changed-at-or-below' : 'changed-above';
}

/**
 * Which rows of the list a diff touches, with every reference resolved
 * against the tree at head. Deterministic: list order, sorted paths, no
 * clock and no absolute path.
 */
export function touched(rows: Row[], changes: Changes, files: Files): Walkthrough {
  const changedPaths = [...changes.files.keys(), ...changes.deleted];
  const namedFiles = new Set<string>();
  const directories: string[] = [];
  const problems: Walkthrough['problems'] = [];

  const report = (id: string, ref: string, resolution: Resolution, label?: Label): RefReport => {
    const labelled = label === undefined ? {} : { label };
    const { path } = splitReference(ref);
    if (label !== 'eval' && !path.endsWith('/')) namedFiles.add(path);

    if (!resolution.ok) {
      problems.push({ id, ref, problem: resolution.problem });
      return { ref, ...labelled, problem: resolution.problem };
    }

    namedFiles.add(resolution.file);
    if (label === undefined && path.endsWith('/')) {
      const prefix = path.endsWith('/') ? path : `${path}/`;
      directories.push(prefix);
      const changedFiles = changedPaths.filter((file) => file.startsWith(prefix)).toSorted();
      return {
        ref,
        file: resolution.file,
        state: changedFiles.length > 0 ? 'changed' : 'unchanged',
        changedFiles,
      };
    }

    const located = resolution.line === undefined ? {} : { line: resolution.line };
    return {
      ref,
      ...labelled,
      file: resolution.file,
      ...located,
      state: stateOf(resolution, changes),
    };
  };

  const rowReports = rows.map((row): RowReport => {
    const implemented = row.implemented.map((ref) =>
      report(row.id, ref, resolveImplemented(ref, files)),
    );
    const validated: RefReport[] = [];
    for (const validation of row.validated) {
      if (validation.label === 'review') continue;
      validated.push(
        report(
          row.id,
          validation.ref,
          resolveValidated(validation.label, validation.ref, files),
          validation.label,
        ),
      );
    }
    const implementationTouched = implemented.some(touches);
    const validationTouched = validated.some(touches);
    return {
      id: row.id,
      invariant: row.invariant,
      touched: implementationTouched || validationTouched,
      implementationTouched,
      validationTouched,
      needsReview: row.validated.some((validation) => validation.label === 'review'),
      implemented,
      validated,
    };
  });

  const unlisted = changedPaths
    .filter(
      (file) => !namedFiles.has(file) && !directories.some((prefix) => file.startsWith(prefix)),
    )
    .toSorted();

  return { rows: rowReports, unlisted: [...new Set(unlisted)], problems };
}
