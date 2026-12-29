import { createHash, randomInt } from "node:crypto";
import { hashPassword, verifyPassword } from "../auth/password.js";

export function generatePin6() {
  return String(randomInt(100000, 1000000));
}

/** Muda a cada PIN gerado e não permite descobrir o PIN nem o hash guardado */
export function marcaDoPin(pinHash: string) {
  return createHash("sha256").update(pinHash).digest("base64url").slice(0, 16);
}

export async function hashPin(pin: string) {
  return hashPassword(pin);
}

export async function verifyPin(pin: string, hash: string) {
  return verifyPassword(pin, hash);
}
