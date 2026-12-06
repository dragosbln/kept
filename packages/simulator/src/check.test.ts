// What the hand-written data must satisfy before a batch runs. Bodies land
// with checkSimulationData.

import { describe, it } from 'vitest';

describe('checkSimulationData', () => {
  it.todo('clean data gives no problems');
  it.todo('reports every problem at once, each located by scenario or persona id');
  it.todo('a duplicate scenario id is a problem, across kinds too');
  it.todo('an id that is not kebab-case is a problem');
  it.todo('an order id that is not in the seed is a problem');
  it.todo('a line id the order does not have is a problem');
  it.todo('a quantity above the line quantity is a problem');
  it.todo('conversation ordinals that skip, decrease or do not start at 1 are a problem');
  it.todo('a matching email with an ask that declares refuse is a problem');
  it.todo('another email with an ask that declares an engine decision is a problem');
  it.todo('the email comparison ignores casing and surrounding whitespace');
  it.todo('a null email opens no order: an ask that declares an engine decision is a problem');
  it.todo('an empty or blank email is a problem: null is the only way to say none');
  it.todo('a blank objective is a problem');
  it.todo('customer text that contains the email of an order it does not open is a problem');
  it.todo(
    'customer text that contains a tracking number of an order it does not open is a problem',
  );
  it.todo('for an unverified lookup, customer text that names a product of the order is a problem');
  it.todo('a refund objective may name the asked products: the brief gives them anyway');
  it.todo('asks across orders of two customers are fine: each is checked against its own order');
  it.todo('a prior refund on an unknown order or line is a problem');
  it.todo('a clock constraint that does not parse, or runs backwards, is a problem');
  it.todo('an inform answer without a clause is a problem');
  it.todo('a duplicate persona id, or a patience below 1, is a problem');
});
