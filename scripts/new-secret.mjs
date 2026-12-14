// scripts/new-secret.mjs — prints a new random NEXTAUTH_SECRET.
// Usage:  npm run new-secret
// Anyone who knows this secret can make a login cookie without the password, so it must be
// random and private. Changing it logs every device out (useful when a phone is lost).

import { randomBytes } from "node:crypto";

console.log("Put this line in .env, replacing the old NEXTAUTH_SECRET line, then restart StockPad:\n");
console.log(`NEXTAUTH_SECRET=${randomBytes(48).toString("base64url")}`);
