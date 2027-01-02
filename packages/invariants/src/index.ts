// Keeps docs/invariants.yaml honest and useful in review (docs/specs/0001):
// every reference resolves to exactly one place, and a diff can be read as
// the list of invariants it touches. Pure functions over text; the command
// in scripts/invariants.ts supplies the files and the diff.
export { ListError, parseList } from './list.js';
export type { ListIssue } from './list.js';
export { resolveImplemented, resolveValidated, splitReference } from './resolve.js';
export { parseDiff } from './diff.js';
export { touched } from './touched.js';
export { renderMarkdown } from './render.js';
export type {
  Changes,
  FileChange,
  Files,
  Label,
  Problem,
  RefReport,
  RefState,
  Resolution,
  Row,
  RowReport,
  Validation,
  Walkthrough,
} from './types.js';
