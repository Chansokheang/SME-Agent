"""The hub's settings, from HUB_* environment variables or hub/.env (never in git)."""

from pathlib import Path

from pydantic import field_validator
from pydantic_settings import BaseSettings, SettingsConfigDict

HUB_ROOT = Path(__file__).resolve().parents[1]


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_prefix="HUB_", env_file=HUB_ROOT / ".env", extra="ignore")

    # The hub's own database and the key that signs nothing but its own files (gitignored).
    data_dir: Path = HUB_ROOT / "data"
    # The Stackee web app every signed-in user sees (one build for everyone; its API calls come back here).
    web_url: str = "http://127.0.0.1:3000"
    # The first account's own Stackee: the owner's, on this PC.
    owner_instance: str = "http://127.0.0.1:8001"
    # Shared with the owner's Stackee (its HUB_SECRET): proves a request really came through the hub.
    # Empty: requests aren't signed, and that Stackee only takes them from its own computer.
    secret: str = ""
    # Anyone may make an account (the first one becomes the owner's). Off: only the owner.
    signup_open: bool = True
    # Behind HTTPS (the lab server): the session cookie is only ever sent over HTTPS.
    cookie_secure: bool = False
    # The hub's address as people open it (https://...): Google sends them back here. Empty: as requested.
    public_url: str = ""
    # The hub's own Google app ("Web application" OAuth client) for "Continue with Google". Empty: no button.
    google_client_id: str = ""
    google_client_secret: str = ""
    # The one Telegram bot everyone shares (made in BotFather; its token from there). Empty: no phone chats.
    # With an https public_url on port 443 (or 80, 88, 8443), Telegram sends updates to the hub (webhook);
    # otherwise the hub asks for them.
    telegram_token: str = ""
    telegram_api: str = "https://api.telegram.org"  # Telegram's Bot API (a stand-in for tests)

    # Online Stackees (docs/plans/hosted-stackee.md, instances.py): a Stackee of their own on this server, one
    # Docker container each, for the people on this list (the owner's friends), so they need no PC.
    # Emails, comma-separated. Empty: nobody gets "Use it online", only "Connect your PC".
    online_emails: str = ""
    # Where each online Stackee keeps its files (<folder>/<user id>/data and /claude), as Docker's host sees
    # the path. Empty: online use is off.
    instances_dir: str = ""
    instance_image: str = "stackee-backend:latest"  # the same backend image as the owner's (backend/Dockerfile)
    instance_ports: str = "18100-18999"  # each one's port on 127.0.0.1
    instance_memory: str = "2g"
    instance_cpus: str = "1"
    instance_pids: int = 512
    # Only for trying it on a PC: the repo folder whose backend code online Stackees run (read-only) instead of
    # the image's own copy, so a change needs no new image. Empty on a server.
    instance_code: str = ""
    docker: str = "docker"  # the Docker command

    @field_validator("public_url")
    @classmethod
    def _as_people_type_it(cls, value: str) -> str:
        """https://x:443 is https://x (compose.hub.yml always adds the port): one spelling for Google's redirect."""
        value = value.rstrip("/")
        return value[: -len(":443")] if value.startswith("https://") and value.endswith(":443") else value


settings = Settings()
