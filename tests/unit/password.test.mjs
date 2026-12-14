// Password rules for staff and manager logins (the .env owner keeps the stricter 12-character rule).
// Run: npm run test:unit
import { test } from "node:test";
import assert from "node:assert/strict";
import { userPasswordProblems, hashPassword, verifyPassword } from "../../lib/password.ts";

test("a reasonable counter password passes", () => {
  assert.deepEqual(userPasswordProblems("Counter#2026", "ravi"), []);
  assert.deepEqual(userPasswordProblems("blue mango 42", "priya"), []);
});

test("weak passwords are refused with a reason", () => {
  const cases = {
    "short1": "shorter than 8",
    "ravi-2026-pass": "username",
    "11111111": "one character",
    "12345678": "run",
    "abcdefgh": "run",
    "87654321": "run",
    "mypassword1": "password",
  };
  for (const [pw, reason] of Object.entries(cases)) {
    const problems = userPasswordProblems(pw, "ravi");
    assert.ok(problems.length > 0, `${pw} should be refused`);
    assert.ok(problems.some(p => p.includes(reason)), `${pw}: expected a reason containing "${reason}", got ${JSON.stringify(problems)}`);
  }
});

test("the username check ignores case", () => {
  assert.ok(userPasswordProblems("RAVI-shop-9", "ravi").length > 0);
});

test("hashes made for logins verify, and only with the right password", () => {
  const h = hashPassword("Counter#2026");
  assert.equal(verifyPassword("Counter#2026", h), true);
  assert.equal(verifyPassword("Counter#2027", h), false);
});

test("password problems read as one sentence for the screen", async () => {
  const { userPasswordError } = await import("../../lib/password.ts");
  assert.equal(userPasswordError("Counter#2026", "ravi"), null);
  assert.equal(userPasswordError("short1", "ravi"), "Password is shorter than 8 characters.");
  assert.equal(userPasswordError("ravi", "ravi"), "Password is shorter than 8 characters and contains the username.");
  assert.equal(userPasswordError("password", "ravi"), "Password contains the word password.");
});
