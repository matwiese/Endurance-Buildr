#!/usr/bin/env node
/**
 * Erzeugt einen Passwort-Hash für server/config.local.json → "users".
 * Aufruf:  node server/hash-password.mjs "MeinPasswort"
 */
import { randomBytes, scryptSync } from "node:crypto";

const pw = process.argv[2];
if (!pw) {
  console.error('Aufruf: node server/hash-password.mjs "Passwort"');
  process.exit(1);
}
const salt = randomBytes(16);
const hash = scryptSync(pw, salt, 32);
console.log(`scrypt$${salt.toString("base64")}$${hash.toString("base64")}`);
