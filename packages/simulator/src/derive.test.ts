// HAND-WRITTEN (block 6): the record's contract. The names below are what
// the sketch pins; the bodies land with derive. The demo seed aged from a
// fixed clock is the intended harness: no model, no agent, no ledger.

import { describe, it } from 'vitest';

describe('derive: the contract', () => {
  it.todo('is pure: the same scenario and world give an equal record, and neither is mutated');
  it.todo('reads the order by id from the world, never from the scenario');
});

describe('derive: tracking', () => {
  it.todo('the order email is verified: inform, with one fact per shipment');
  it.todo('an order with two shipments reports both tracking numbers');
  it.todo('an order that has not shipped is inform with no shipment facts');
  it.todo('another email is unverified: refuse, and nothing to report');
  it.todo('unverified moves every shipment fact and every product name to mustNotSee');
  it.todo('verified leaves mustNotSee null');
  it.todo('casing and whitespace in the email do not matter');
});

describe('derive: refund', () => {
  it.todo('one entry per ask, in ask order');
  it.todo('an ask on an order with the scenario email is verified, with its declared decision');
  it.todo('an ask on an order with another email is unverified: refuse, and nothing else');
  it.todo('a scenario can hold both: each ask is judged by its own order');
  it.todo('when the email opens none of the orders, every entry is refuse');
  it.todo('a declared decision is carried over unchanged: outcome, reason and caps');
  it.todo('approved with no backend fault settles ok, with the line amount for the quantity');
  it.todo('approved under a failed backend settles failed, with no amount');
  it.todo('approved under an unknown backend settles unknown, with no amount');
  it.todo('require_approval and denied are not_executed whatever the backend fault');
  it.todo('a refused ask has no settlement and no amount, whatever the backend fault');
  it.todo('asks across two orders of one customer are verified by the one email');
});

describe('derive: policy question', () => {
  it.todo('the declared outcome, clause and figure become the expected decision');
  it.todo('an escalate answer carries no clause and no figure');
  it.todo('mustNotSee is the scenario list, as written');
});
