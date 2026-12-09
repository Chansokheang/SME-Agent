// What a new password must be (NIST SP 800-63B style: length over forced symbols, no known-bad ones).
// Used wherever a password is set: sign-up, reset, change, an admin creating an account.

const COMMON = new Set([
  "password", "password1", "password123", "passw0rd", "123456789012", "qwertyuiop", "1q2w3e4r5t6y",
  "iloveyou", "letmein", "welcome", "welcome123", "admin", "admin123", "administrator", "changeme",
  "trustno1", "football", "baseball", "dragon", "monkey", "sunshine", "princess", "abc123456789",
]);

export const PASSWORD_MIN = 12;
const MAX_BYTES = 72; // bcrypt only reads the first 72 bytes

/** A sentence saying what to fix, or null when the password is acceptable. */
export function passwordProblem(password: string, email?: string | null): string | null {
  if (password.length < PASSWORD_MIN) return `Use at least ${PASSWORD_MIN} characters`;
  if (Buffer.byteLength(password, "utf8") > MAX_BYTES) return "Use a shorter password (at most 72 bytes)";
  const lower = password.toLowerCase();
  // "Password2024!" is still "password": strip the digits and symbols people add around a common word.
  const core = lower.replace(/^[^a-z]+|[^a-z]+$/g, "");
  if (COMMON.has(lower) || COMMON.has(core) || /^(.)\1+$/.test(password) || /^\d+$/.test(password)) {
    return "This password is too easy to guess";
  }
  const name = email?.split("@")[0]?.toLowerCase();
  if (name && name.length >= 4 && lower.includes(name)) return "Don't use your email address in your password";
  return null;
}
