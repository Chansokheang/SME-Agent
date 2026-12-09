"""Encryption of sensitive fields at rest (AES-256-GCM) and blind indexes to look them up.

Use for data that would hurt someone if the database leaked: national ID / passport / tax numbers,
bank or card details, health notes, private documents' text, third-party access tokens.
Store `encrypt(value)` in a String column (named e.g. `tax_id_enc`); read it back with `decrypt(...)`
in the service layer. To find a row by an encrypted value, store `blind_index(value)` in a second,
indexed column (`tax_id_index`) and query by that, never by the plain value.

Key: DATA_ENCRYPTION_KEY (at least 32 random characters). To rotate it, move the old key to
DATA_ENCRYPTION_KEYS_OLD (comma-separated): old values still decrypt, new ones use the new key.
Values look like "enc:v1:<key id>:<iv|tag|ciphertext, base64url>" (the same format as the TypeScript
starter, so either can read the other's values)."""

import base64
import hashlib
import hmac
import os
from dataclasses import dataclass
from functools import lru_cache

from cryptography.hazmat.primitives import hashes
from cryptography.hazmat.primitives.ciphers.aead import AESGCM
from cryptography.hazmat.primitives.kdf.hkdf import HKDF

from .config import get_settings

PREFIX = "enc:v1:"


@dataclass(frozen=True)
class _Key:
    id: str
    enc: bytes
    index: bytes


def _derive(material: str, info: str) -> bytes:
    return HKDF(algorithm=hashes.SHA256(), length=32, salt=b"field-encryption", info=info.encode()).derive(
        material.encode())


def _make_key(material: str) -> _Key:
    return _Key(id=_derive(material, "key-id")[:4].hex(), enc=_derive(material, "aes-256-gcm"),
                index=_derive(material, "blind-index"))


@lru_cache
def _keyring() -> tuple[_Key, dict[str, _Key]]:
    settings = get_settings()
    if len(settings.encryption_key) < 32:
        raise RuntimeError("DATA_ENCRYPTION_KEY is not set (at least 32 characters)")
    current = _make_key(settings.encryption_key)
    keys = {current.id: current}
    for old in settings.old_encryption_keys:
        key = _make_key(old)
        keys[key.id] = key
    return current, keys


def _b64(data: bytes) -> str:
    return base64.urlsafe_b64encode(data).rstrip(b"=").decode()


def _unb64(text: str) -> bytes:
    return base64.urlsafe_b64decode(text + "=" * (-len(text) % 4))


def is_encrypted(value: object) -> bool:
    return isinstance(value, str) and value.startswith(PREFIX)


def encrypt(plain: str) -> str:
    current, _ = _keyring()
    iv = os.urandom(12)
    sealed = AESGCM(current.enc).encrypt(iv, plain.encode(), None)  # ciphertext + 16-byte tag
    body, tag = sealed[:-16], sealed[-16:]
    return f"{PREFIX}{current.id}:{_b64(iv + tag + body)}"


def decrypt(stored: str) -> str:
    """The plain value; raises if the value was changed or its key is not configured (never returns garbage)."""
    if not is_encrypted(stored):
        raise ValueError("Not an encrypted value")
    key_id, _, payload = stored[len(PREFIX):].partition(":")
    key = _keyring()[1].get(key_id)
    if not key or not payload:
        raise ValueError("This value was encrypted with a key that is no longer configured")
    raw = _unb64(payload)
    iv, tag, body = raw[:12], raw[12:28], raw[28:]
    return AESGCM(key.enc).decrypt(iv, body + tag, None).decode()


def encrypt_optional(plain: str | None) -> str | None:
    return encrypt(plain) if plain else None


def decrypt_optional(stored: str | None) -> str | None:
    return decrypt(stored) if stored else None


def blind_index(plain: str) -> str:
    """A keyed hash for exact-match lookups of an encrypted value."""
    current, _ = _keyring()
    return hmac.new(current.index, plain.strip().lower().encode(), hashlib.sha256).hexdigest()


def mask(plain: str, visible: int = 4) -> str:
    """Shows only the end of a sensitive value on screen: "•••• 1234"."""
    return "••••" if len(plain) <= visible else f"•••• {plain[-visible:]}"
