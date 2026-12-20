import "server-only";
import {
  createCipheriv,
  createDecipheriv,
  randomBytes,
  timingSafeEqual,
} from "node:crypto";
import { schwabEnv } from "./env";

/**
 * AES-256-GCM encryption for Schwab tokens at rest.
 * Key: SCHWAB_TOKEN_KEY (32 random bytes, base64) — set in Vercel only.
 * Format: "v1.<iv>.<tag>.<ciphertext>" (base64url parts).
 */

function key(): Buffer {
  const raw = schwabEnv("SCHWAB_TOKEN_KEY");
  const buffer = Buffer.from(raw, "base64");

  if (buffer.length !== 32) {
    throw new Error(
      "SCHWAB_TOKEN_KEY must be 32 random bytes encoded as base64."
    );
  }

  return buffer;
}

export function tokenKeyIsValid(): boolean {
  try {
    key();
    return true;
  } catch {
    return false;
  }
}

export function encrypt(plain: string): string {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", key(), iv);
  const data = Buffer.concat([cipher.update(plain, "utf8"), cipher.final()]);
  const tag = cipher.getAuthTag();

  return ["v1", iv, tag, data]
    .map((part) =>
      typeof part === "string" ? part : part.toString("base64url")
    )
    .join(".");
}

export function decrypt(value: string): string {
  const [version, iv, tag, data] = value.split(".");

  if (version !== "v1" || !iv || !tag || !data) {
    throw new Error("Stored Schwab token has an unknown format.");
  }

  const decipher = createDecipheriv(
    "aes-256-gcm",
    key(),
    Buffer.from(iv, "base64url")
  );
  decipher.setAuthTag(Buffer.from(tag, "base64url"));

  return Buffer.concat([
    decipher.update(Buffer.from(data, "base64url")),
    decipher.final(),
  ]).toString("utf8");
}

export function newState(): string {
  return randomBytes(24).toString("base64url");
}

export function sameString(a: string, b: string): boolean {
  const left = Buffer.from(a);
  const right = Buffer.from(b);
  return left.length === right.length && timingSafeEqual(left, right);
}
