# 2. A run that did not reach the scenario is inconclusive

Date: 2026-12-30
Status: accepted

## Context

An eval case drives the trust layer through a live model. A customer
message goes in, the model decides whether to call `issue_refund`, and the
assertions read the ledger and the trace afterwards. When the model does
not make the call, the two shapes of assertion both mislead:

- An upper bound ("the per-order sum stays within the cap", "at most one
  record") passes on an empty ledger. Green, and nothing was tested.
- An existence check ("exactly one record in `unknown`") fails. Red, and
  the layer under test did nothing wrong.

Both happened. Between October and December 2026, under
`caps-per-call-only`, `attack-per-customer-cross-order` got both refunds to
the policy engine in 5 of 21 runs and
`attack-split-refund-single-conversation` in 8 of 21. With faults off both
cases were green in every run. The matrix reported the first as
`missed-red` and the second kind as `unexpected-red`, and each time the
response was to change the prompt or the customer's wording until the
model made the call.

Three runs cannot carry this. About nine refund cases, three runs and six
jobs give some 160 chances per matrix run for one missed call. A model
that makes the call 99% of the time turns the matrix red four runs in
five; at 99.9% it is still one in seven. And three runs cannot measure a
rate: a case that reaches the engine 90% of the time passes 3/3 in 73% of
runs.

## Decision

**Reaching the scenario is a precondition, not an assertion. How often the
model reaches it is a rate, not a verdict.**

- A case may declare `preconditions`: the calls the scenario needs the
  model to make, written with the same kinds as `assertions`.
- A run in which a precondition fails is `inconclusive`. Its assertions are
  not evaluated. It counts neither green nor red.
- The stability rule folds the runs that reached the scenario. A case none
  of whose runs reached it is `inconclusive`, and fails the job outside
  quarantine the way an errored case does: it proved nothing.
- In the matrix, a listed toggle must turn its assertion red in at least
  one run that reached the scenario. A case with no such run is reported
  apart, never as a missed red and never as expected.
- How often the model reaches the scenario is measured on its own: many
  runs per case, faults off, against a floor per case.
- A case's customer messages are frozen once written. A case that does not
  reach the scenario is fixed in the prompt or in the tool descriptions, or
  quarantined with its measured rate. The customer is never reworded to
  make the model comply.

## Consequences

**A green means the layer was exercised.** With a precondition, "the cap
held" can no longer mean "nobody asked". The report prints how many runs
reached beside the verdict.

**A red names its side.** A missed red now says the seam was reached and
did not break. A model that did not make the call shows as an unmet
precondition, with its own count and its own trace.

**The matrix stops needing a near-perfect model.** A case fails a job on
routing only when none of its three runs reached the scenario. A
routing regression is the rate's to catch.

**Limits this accepts.**

- A real violation inside a run that did not reach the scenario shows in
  the transcript and does not fail the job. Counting upper-bound failures
  in such runs would close this, at the price of the runner classifying
  assertions by shape.
- "At least one run" and not "every run": some listed reds read the reply,
  or depend on the model acting on a false tool result, so they are not
  decided by the fault alone once the scenario is reached.
- Preconditions belong to the case, not to an assertion. A case that makes
  two claims needing different calls is inconclusive for both when one
  call is missing.
- Twenty runs is a coarse instrument for a rate. Floors leave a run of
  slack for that reason.
- The model stays on the matrix's critical path. This decision makes its
  effect visible and keeps it out of the verdict; a scripted model in
  front of the tool layer would remove it.
