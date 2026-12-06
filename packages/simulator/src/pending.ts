/**
 * The placeholder body of plumbing whose signature landed with the skeleton.
 * The hand-written bodies use `notImplemented` from @kept-hq/evals instead,
 * so a thrown message says whose turn it is.
 */
export function plumbingPending(what: string): never {
  throw new Error(`${what} is not implemented yet: plumbing, lands after the skeleton review`);
}
