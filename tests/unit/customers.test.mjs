import { test } from "node:test";
import assert from "node:assert/strict";
import { sameCustomerName } from "../../lib/customers.ts";

test("a name typed with different capitals or spaces is the same customer", () => {
  assert.equal(sameCustomerName("Mohan Lal", "  mohan   LAL "), true);
});

test("a different name on the same phone number is a different customer", () => {
  assert.equal(sameCustomerName("Mohan Lal", "Rahul Lal"), false);
});
