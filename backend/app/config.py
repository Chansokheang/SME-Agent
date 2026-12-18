from pathlib import Path

from pydantic_settings import BaseSettings, SettingsConfigDict

REPO_ROOT = Path(__file__).resolve().parents[2]


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_file=REPO_ROOT / ".env", extra="ignore")

    pipeline_dir: Path = REPO_ROOT / "pipeline"
    # Platform-private files (combined stage prompts...). A Docker volume in production.
    data_dir: Path = REPO_ROOT / "data"
    workspaces_dir: Path = REPO_ROOT / "workspaces"
    # Stackee running on your own computer: each project can live in a folder you pick on this PC.
    # Set LOCAL_FOLDERS=true only there, never on a server other people can reach.
    local_folders: bool = False
    # Where a new project's folder is suggested when local folders are on.
    projects_root: Path = Path.home() / "Gagesite Projects"
    # Docker on your own computer (compose.local.yml): the projects folder as the computer itself
    # names it (e.g. C:\Users\me\Gagesite Projects), mounted at projects_root. Empty otherwise.
    host_projects_root: str = ""
    database_url: str = f"sqlite:///{(REPO_ROOT / 'data' / 'app.db').as_posix()}"

    # Path to the claude CLI; found on PATH when empty.
    claude_bin: str = ""
    codex_bin: str = ""  # the Codex CLI, for bots on OpenAI (default: `codex` on PATH)
    codex_model: str = ""  # OpenAI model for Codex runs (default: Codex's own default)
    # How many `claude -p` runs may execute at once (one subscription: keep at 1).
    # Runs at once across all projects: the agent team with a UI and an API developer needs 2.
    max_concurrent_runs: int = 3
    # Runs at once on ONE account. 1 is the safe choice: parallel runs on one subscription use up its
    # limit faster. Bots on different accounts run side by side whatever this says.
    runs_per_account: int = 1

    cors_origins: list[str] = ["http://localhost:3000"]

    # Fernet key that encrypts owners' database connection strings. When empty, a key is
    # generated once and kept in secret_key_file (data/ is gitignored and a Docker volume).
    secret_key: str = ""
    secret_key_file: Path = REPO_ROOT / "data" / "secret.key"

    # Opened from the internet (compose profile "public"): the one password that signs people in,
    # and the public port Stackee answers on (the sign-in page lives there). See app/access.py.
    gagesite_password: str = ""
    # Behind Stackee's hub (hub/: accounts for the public): the secret this Stackee shares with it. Set, every
    # request must be signed by the hub or come from this computer (app/hub_trust.py). Empty: as before.
    hub_secret: str = ""
    # A friend's online Stackee on the hub's server (HOSTED=1, set by hub/app/instances.py): there is no PC of
    # theirs here, so what needs one (a folder on it) offers "Connect your PC" instead.
    hosted: bool = False
    # Stackee's own Google app (a "Desktop app" OAuth client, made once by whoever runs Stackee): with it,
    # owners connect Gmail, Drive and the rest with just "Sign in with Google". Kept in .env, never in git.
    stackee_google_client_id: str = ""
    stackee_google_client_secret: str = ""
    # Stackee's own Kakao app (Kakao Developers): KakaoTalk then signs in with one button.
    stackee_kakao_rest_api_key: str = ""
    stackee_kakao_client_secret: str = ""
    public_port: int = 0
    # Public links through Cloudflare quick tunnels (compose profile "tunnel"): the local status
    # ports where each tunnel reports its link. 0 = no tunnel. See app/tunnel.py.
    tunnel_app_metrics: int = 0
    tunnel_preview_metrics: int = 0
    tunnel_api_metrics: int = 0


settings = Settings()
