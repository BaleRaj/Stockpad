import { test } from "node:test";
import assert from "node:assert/strict";
import { normalizeUsername, usernameProblem, ENV_OWNER_ID, looksLikeLoginName } from "../../lib/users.ts";

test("usernames are trimmed and lowercased", () => {
  assert.equal(normalizeUsername("  Ravi.K "), "ravi.k");
  assert.equal(normalizeUsername("MEENA"), "meena");
});

test("valid usernames have no problem", () => {
  for (const u of ["ravi", "ravi.k", "shop_2", "a-b", "abc", "x".repeat(30)]) assert.equal(usernameProblem(u), null, u);
});

test("invalid usernames are explained", () => {
  assert.match(usernameProblem("ab"), /at least 3/);
  assert.match(usernameProblem("x".repeat(31)), /30/);
  assert.match(usernameProblem("ravi@shop"), /letters, numbers/);
  assert.match(usernameProblem("has space"), /letters, numbers/);
  assert.match(usernameProblem("Ravi"), /letters, numbers/, "must be given the lowercased form");
});

test("the .env owner has the fixed id 'owner'", () => {
  assert.equal(ENV_OWNER_ID, "owner");
});

test("a typed login name is shown in the log only when it could be a login name", () => {
  assert.equal(looksLikeLoginName("ravi"), true);
  assert.equal(looksLikeLoginName("owner@shop.in"), true);
  assert.equal(looksLikeLoginName("counter#2026"), false, "looks like a password typed in the wrong box");
  assert.equal(looksLikeLoginName("blue mango 42"), false);
});
