// Server only (never import it in a "use client" file).
// Encryption of sensitive fields at rest (AES-256-GCM) and blind indexes to look them up.
//
// Use for data that would hurt someone if the database leaked: national ID / passport / tax numbers,
// bank or card details, health notes, private documents' text, third-party access tokens.
// Store `encrypt(value)` in a String column (named e.g. `taxIdEnc`); read it back with `decrypt(...)`
// in the service layer. To find a row by an encrypted value, store `blindIndex(value)` in a second,
// indexed column (`taxIdIndex`) and query by that, never by the plain value.
//
// Key: DATA_ENCRYPTION_KEY (at least 32 random characters). To rotate it, move the old key to
// DATA_ENCRYPTION_KEYS_OLD (comma-separated): old values still decrypt, new ones use the new key.
// Values look like "enc:v1:<key id>:<iv|tag|ciphertext, base64url>".
import "server-only";
import { createCipheriv, createDecipheriv, createHmac, hkdfSync, randomBytes } from "node:crypto";

type Key = { id: string; enc: Buffer; index: Buffer };
const PREFIX = "enc:v1:";

const derive = (material: string, info: string) =>
  Buffer.from(hkdfSync("sha256", material, "field-encryption", info, 32));

function makeKey(material: string): Key {
  return {
    id: derive(material, "key-id").subarray(0, 4).toString("hex"),
    enc: derive(material, "aes-256-gcm"),
    index: derive(material, "blind-index"),
  };
}

let keys: { current: Key; all: Map<string, Key> } | undefined;
function keyring() {
  if (keys) return keys;
  const material = process.env.DATA_ENCRYPTION_KEY ?? "";
  if (material.length < 32) throw new Error("DATA_ENCRYPTION_KEY is not set (at least 32 characters)");
  const current = makeKey(material);
  const all = new Map([[current.id, current]]);
  for (const old of (process.env.DATA_ENCRYPTION_KEYS_OLD ?? "").split(",").map((k) => k.trim())) {
    if (old.length >= 32) {
      const key = makeKey(old);
      all.set(key.id, key);
    }
  }
  keys = { current, all };
  return keys;
}

export const isEncrypted = (value: unknown): value is string => typeof value === "string" && value.startsWith(PREFIX);

export function encrypt(plain: string): string {
  const { current } = keyring();
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", current.enc, iv);
  const body = Buffer.concat([cipher.update(plain, "utf8"), cipher.final()]);
  return `${PREFIX}${current.id}:${Buffer.concat([iv, cipher.getAuthTag(), body]).toString("base64url")}`;
}

/** The plain value; throws if the value was changed or the key is unknown (never returns garbage). */
export function decrypt(stored: string): string {
  if (!isEncrypted(stored)) throw new Error("Not an encrypted value");
  const [id, payload] = stored.slice(PREFIX.length).split(":");
  const key = keyring().all.get(id);
  if (!key || !payload) throw new Error("This value was encrypted with a key that is no longer configured");
  const raw = Buffer.from(payload, "base64url");
  const decipher = createDecipheriv("aes-256-gcm", key.enc, raw.subarray(0, 12));
  decipher.setAuthTag(raw.subarray(12, 28));
  return Buffer.concat([decipher.update(raw.subarray(28)), decipher.final()]).toString("utf8");
}

export const encryptOptional = (plain: string | null | undefined) => (plain ? encrypt(plain) : null);
export const decryptOptional = (stored: string | null | undefined) => (stored ? decrypt(stored) : null);

/** A keyed hash for exact-match lookups of an encrypted value (normalise first: trim, lower-case...). */
export const blindIndex = (plain: string) =>
  createHmac("sha256", keyring().current.index).update(plain.trim().toLowerCase()).digest("hex");

/** Shows only the end of a sensitive value on screen: "•••• 1234". */
export const mask = (plain: string, visible = 4) => (plain.length <= visible ? "••••" : `•••• ${plain.slice(-visible)}`);
