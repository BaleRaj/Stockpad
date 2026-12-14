// scripts/hash-password.mjs — turns a password into a hash for ADMIN_PASSWORD_HASH in .env.
// Usage:  npm run hash-password
// Then in .env: put the printed line in, and delete the ADMIN_PASSWORD line.
// Must match lib/password.ts (scrypt, N=16384, r=8, p=1, 32-byte key).

import { randomBytes, scryptSync } from "node:crypto";
import { createInterface } from "node:readline";

// Typed passwords show as stars, including when readline redraws the line (Backspace).
function askHidden(question) {
  return new Promise(resolve => {
    const rl = createInterface({ input: process.stdin, output: process.stdout, terminal: true });
    rl._writeToOutput = s => {
      if (s.startsWith(question)) rl.output.write(question + "*".repeat(s.length - question.length));
      else if (/^[\r\n]+$/.test(s)) rl.output.write(s);
      else rl.output.write("*".repeat(s.length));
    };
    rl.question(question, answer => { rl.close(); resolve(answer); });
  });
}

// Piped input (for scripts and tests): the password on the first line, repeated on the second.
async function readPiped() {
  let text = "";
  for await (const chunk of process.stdin) text += chunk;
  const [a = "", b = ""] = text.split(/\r?\n/);
  return [a, b];
}

const [pw, again] = process.stdin.isTTY
  ? [await askHidden("New password: "), await askHidden("Type it again: ")]
  : await readPiped();

if (pw !== again) { console.error("The two passwords are different. Nothing was changed."); process.exit(1); }

const kinds = [/[a-z]/, /[A-Z]/, /[0-9]/, /[^A-Za-z0-9]/].filter(r => r.test(pw)).length;
if (pw.length < 12 || kinds < 3) {
  console.error("Too weak: use at least 12 characters with 3 of: small letters, capitals, digits, symbols.");
  process.exit(1);
}

const salt = randomBytes(16);
const hash = scryptSync(pw, salt, 32, { N: 16384, r: 8, p: 1 });
console.log("\nPut this line in .env and delete the ADMIN_PASSWORD line:\n");
console.log(`ADMIN_PASSWORD_HASH=${["scrypt", 16384, 8, 1, salt.toString("base64url"), hash.toString("base64url")].join(":")}`);
console.log("\nThen restart StockPad.");
