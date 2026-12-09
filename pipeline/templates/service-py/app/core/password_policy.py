"""What a new password must be (NIST SP 800-63B style: length over forced symbols, no known-bad ones).
Used wherever a password is set: sign-up, reset, change, an admin creating an account."""

import re

COMMON = {
    "password", "password1", "password123", "passw0rd", "123456789012", "qwertyuiop", "1q2w3e4r5t6y",
    "iloveyou", "letmein", "welcome", "welcome123", "admin", "admin123", "administrator", "changeme",
    "trustno1", "football", "baseball", "dragon", "monkey", "sunshine", "princess", "abc123456789",
}
PASSWORD_MIN = 12
MAX_BYTES = 72  # bcrypt only reads the first 72 bytes


def password_problem(password: str, email: str | None = None) -> str | None:
    """A sentence saying what to fix, or None when the password is acceptable."""
    if len(password) < PASSWORD_MIN:
        return f"Use at least {PASSWORD_MIN} characters"
    if len(password.encode()) > MAX_BYTES:
        return "Use a shorter password (at most 72 bytes)"
    lower = password.lower()
    # "Password2024!" is still "password": strip the digits and symbols people add around a common word.
    core = re.sub(r"^[^a-z]+|[^a-z]+$", "", lower)
    if lower in COMMON or core in COMMON or re.fullmatch(r"(.)\1+", password) or password.isdigit():
        return "This password is too easy to guess"
    name = (email or "").split("@")[0].lower()
    if len(name) >= 4 and name in lower:
        return "Don't use your email address in your password"
    return None
