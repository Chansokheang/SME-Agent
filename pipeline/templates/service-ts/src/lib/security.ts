// Password hashing and sign-in tokens. No HTTP here.
//
// - Passwords: bcrypt, cost 12. Never stored, logged or returned in any other form.
// - Access token: a JWT (HS256) valid for ACCESS_TOKEN_MINUTES (15), sent as "Authorization: Bearer <token>".
//   It carries the user id (sub), role and a unique id (jti), with issuer and audience checked on every read.
// - Refresh token: 32 random bytes, valid for REFRESH_TOKEN_DAYS (7). Only its SHA-256 hash is stored
//   (RefreshToken table); each use replaces it with a new one (rotation), and reusing an old one
//   revokes the whole sign-in (see modules/auth/auth.service.ts).
import { createHash, randomBytes, randomUUID } from "node:crypto";
import bcrypt from "bcryptjs";
import { jwtVerify, SignJWT } from "jose";
import { env } from "../config/env.js";

export type TokenUser = { userId: string; role: string };

const BCRYPT_COST = 12;
// Compared against when the email is unknown, so a wrong email takes as long as a wrong password.
let dummyHash: Promise<string> | undefined;
const dummy = () => (dummyHash ??= bcrypt.hash("not-a-real-password", BCRYPT_COST));

function secret() {
  if (!env.jwtSecret) throw new Error("SERVICE_JWT_SECRET is not set");
  return new TextEncoder().encode(env.jwtSecret);
}

export const hashPassword = (password: string) => bcrypt.hash(password, BCRYPT_COST);

/** Constant-time check; a missing hash still spends the same time (no account guessing by timing). */
export async function checkPassword(password: string, hash: string | null | undefined) {
  const ok = await bcrypt.compare(password, hash || (await dummy()));
  return ok && Boolean(hash);
}

export async function signAccessToken(user: TokenUser) {
  // ims: the moment of issue in milliseconds, so "sign out everywhere" also ends tokens from the same second.
  return new SignJWT({ role: user.role, typ: "access", ims: Date.now() })
    .setProtectedHeader({ alg: "HS256", typ: "JWT" })
    .setSubject(user.userId)
    .setJti(randomUUID())
    .setIssuer(env.jwtIssuer)
    .setAudience(env.jwtAudience)
    .setIssuedAt()
    .setExpirationTime(`${env.accessMinutes}m`)
    .sign(secret());
}

/** The token's user, or null when it is missing, forged, expired or not an access token. */
export async function readAccessToken(token: string): Promise<(TokenUser & { issuedAt: number }) | null> {
  try {
    const { payload } = await jwtVerify(token, secret(), {
      algorithms: ["HS256"],
      issuer: env.jwtIssuer,
      audience: env.jwtAudience,
    });
    if (payload.typ !== "access" || !payload.sub) return null;
    const issuedAt = Number(payload.ims ?? Number(payload.iat ?? 0) * 1000);
    return { userId: String(payload.sub), role: String(payload.role), issuedAt };
  } catch {
    return null;
  }
}

/** A new opaque refresh token: give `token` to the client, store only `hash`. */
export function newRefreshToken() {
  const token = randomBytes(32).toString("base64url");
  return { token, hash: hashToken(token), expiresAt: new Date(Date.now() + env.refreshDays * 86_400_000) };
}

export const hashToken = (token: string) => createHash("sha256").update(token).digest("hex");

export const accessSeconds = () => env.accessMinutes * 60;
