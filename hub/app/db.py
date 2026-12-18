"""The hub's own small database: accounts, their sign-in sessions and their paired PCs. Each user's projects,
keys and chats stay in their own Stackee, never here."""

import secrets
from datetime import datetime, timezone

from sqlmodel import Field, SQLModel, create_engine

from .config import settings


def utcnow() -> datetime:
    return datetime.now(timezone.utc)


class User(SQLModel, table=True):
    id: str = Field(default_factory=lambda: secrets.token_hex(8), primary_key=True)
    email: str = Field(index=True, unique=True)
    name: str = ""
    password_hash: str = ""  # passwords.hash(); empty for an account that only signs in with Google
    google_sub: str | None = Field(default=None, index=True)
    is_owner: bool = False  # the first account: the person who runs this hub
    # Where this user's own Stackee answers (their PC through the relay, or a hosted one). None: not yet.
    instance_url: str | None = None
    created_at: datetime = Field(default_factory=utcnow)


class Instance(SQLModel, table=True):
    """A user's online Stackee: a Docker container on this server (instances.py)."""

    user_id: str = Field(primary_key=True, foreign_key="user.id")
    port: int = Field(index=True, unique=True)  # where it answers, on 127.0.0.1
    # Shared with that Stackee only (its HUB_SECRET): the hub signs this user's requests with it, and no
    # other user's Stackee (or anything else on the server) can make a signature it accepts.
    secret: str
    created_at: datetime = Field(default_factory=utcnow)


def instance_of(user: User) -> str:
    """Where this user's Stackee answers straight from the hub (not through their PC's connector), or "".
    The owner's is HUB_OWNER_INSTANCE, read each time: their Stackee on the hub's own server can be added
    or moved after they signed up."""
    return settings.owner_instance if user.is_owner else (user.instance_url or "")


class HubSession(SQLModel, table=True):
    id: str = Field(primary_key=True)  # sha256 of the cookie's token: the token itself is never stored
    user_id: str = Field(foreign_key="user.id", index=True)
    created_at: datetime = Field(default_factory=utcnow)
    expires_at: datetime
    last_seen: datetime = Field(default_factory=utcnow)


class Device(SQLModel, table=True):
    """A user's PC, paired with a one-time code: its connector (connector/) dials the relay (relay.py) with this
    device's token. One per user: their PC runs their one Stackee, so pairing another PC replaces it."""
    id: str = Field(default_factory=lambda: secrets.token_hex(8), primary_key=True)
    user_id: str = Field(foreign_key="user.id", index=True)
    name: str = ""
    token_hash: str = Field(index=True, unique=True)  # sha256 of the connector's token, never the token
    created_at: datetime = Field(default_factory=utcnow)
    last_seen: datetime | None = None


class PairCode(SQLModel, table=True):
    """A code shown on the Devices page, typed into the connector once. Only its sha256 is kept."""
    id: str = Field(primary_key=True)
    user_id: str = Field(foreign_key="user.id", index=True)
    expires_at: datetime


class InstanceKey(SQLModel, table=True):
    """Proves a request comes from one user's own Stackee (its phone chats through the hub's Telegram bot).
    Given to a PC when it's paired; only its sha256 is kept."""
    id: str = Field(primary_key=True)
    user_id: str = Field(foreign_key="user.id", index=True)
    device_id: str | None = Field(default=None, index=True)
    created_at: datetime = Field(default_factory=utcnow)


class TelegramChat(SQLModel, table=True):
    """A Telegram chat paired with a user, on the hub's shared bot: its messages go to that user's Stackee."""
    id: str = Field(primary_key=True)  # Telegram's chat id
    user_id: str = Field(foreign_key="user.id", index=True)
    created_at: datetime = Field(default_factory=utcnow)


class TelegramCode(SQLModel, table=True):
    """A pairing code a user's Stackee showed them, to send to the shared bot. Only its sha256 is kept."""
    id: str = Field(primary_key=True)
    user_id: str = Field(foreign_key="user.id", index=True)
    expires_at: datetime


class TelegramUpdate(SQLModel, table=True):
    """A message (or a button tap) waiting for a user's Stackee to collect it: kept while their PC is off.
    Ids only ever grow (never reused once the queue empties): a Stackee's offset says what it has taken."""
    __table_args__ = {"sqlite_autoincrement": True}
    id: int | None = Field(default=None, primary_key=True)
    user_id: str = Field(foreign_key="user.id", index=True)
    body: str  # the update as Telegram sent it (JSON)
    created_at: datetime = Field(default_factory=utcnow)


def make_engine(url: str | None = None):
    if url is None:
        settings.data_dir.mkdir(parents=True, exist_ok=True)
        url = f"sqlite:///{(settings.data_dir / 'hub.db').as_posix()}"
    return create_engine(url, connect_args={"check_same_thread": False})


engine = make_engine()


def init_db() -> None:
    SQLModel.metadata.create_all(engine)
