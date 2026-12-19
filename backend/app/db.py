from datetime import datetime, timezone
from uuid import uuid4

from sqlmodel import Field, Session, SQLModel, create_engine

from .config import settings


def utcnow() -> datetime:
    return datetime.now(timezone.utc)


def new_id() -> str:
    return uuid4().hex[:12]


class Project(SQLModel, table=True):
    id: str = Field(default_factory=new_id, primary_key=True)
    name: str
    created_at: datetime = Field(default_factory=utcnow)
    # A folder the owner picked on their own computer (local folders on). None = workspaces/<id>.
    folder: str | None = None
    # Which Claude account each bot runs on, as JSON {bot key: account id or "computer"}.
    # A bot not listed runs on the active account.
    bot_accounts: str | None = None
    # The team as the owner wired it, for the lead (JSON, see lead.py): how the lead works (mode),
    # and each bot on the team in wiring order with its approval choice and extra instructions.
    team_config: str | None = None
    # What the lead is doing (JSON, see lead.py): idle, working with a bot, or waiting for the owner.
    lead_state: str | None = None
    # A saved bot run on its own, outside any project: the saved bot's id. Such a project holds only
    # that bot, has its own chat and files, and isn't listed with the owner's projects.
    solo_bot: str | None = Field(default=None, index=True)


class Template(SQLModel, table=True):
    """A project's pipeline saved for reuse: its team as wired (bots, order, approvals, notes,
    skills, connectors, canvas layout), which account each bot runs on, and the kind of project it
    was. A new project made from it starts with that team, ready to run."""
    id: str = Field(default_factory=new_id, primary_key=True)
    name: str
    description: str = ""
    created_at: datetime = Field(default_factory=utcnow)
    # The project it was saved from, as it was named then.
    source_name: str | None = None
    team_config: str
    bot_accounts: str | None = None
    # How the project started (JSON: kind, setup, api_language).
    start: str | None = None


class StageState(SQLModel, table=True):
    id: int | None = Field(default=None, primary_key=True)
    project_id: str = Field(index=True, foreign_key="project.id")
    stage_key: str
    # locked | active | approved
    status: str = "locked"
    # Claude Code session used for this stage's conversation.
    session_id: str | None = None
    # Which version of the stage's instructions that conversation has seen. A resumed Claude
    # session keeps the instructions it started with, so newer ones are passed along once.
    prompt_hash: str | None = None
    approved_at: datetime | None = None
    artifact_hash: str | None = None


class Message(SQLModel, table=True):
    id: int | None = Field(default=None, primary_key=True)
    project_id: str = Field(index=True, foreign_key="project.id")
    stage_key: str
    # user | assistant | error
    role: str
    content: str
    run_id: str | None = None
    # Files the owner attached (JSON list of {file, name, kind}), shown with the message.
    attachments: str | None = None
    # An AI reply's work in order (JSON list of {t: "text", text} | {t: "tool", name, summary}),
    # so the chat can fold the working steps away and show the final answer.
    steps: str | None = None
    created_at: datetime = Field(default_factory=utcnow)


class Run(SQLModel, table=True):
    id: str = Field(default_factory=new_id, primary_key=True)
    project_id: str = Field(index=True, foreign_key="project.id")
    stage_key: str
    # running | succeeded | failed
    status: str = "running"
    session_id: str | None = None
    cost_usd: float | None = None
    error: str | None = None
    started_at: datetime = Field(default_factory=utcnow)
    finished_at: datetime | None = None
    # Which Claude account ran it: a saved account's name, or "This computer's login".
    account: str | None = None


class ClaudeAccount(SQLModel, table=True):
    """A Claude account Stackee can run on, added with a token from `claude setup-token` (a Claude
    subscription) or an API key from the Anthropic Console (paid per use).
    The one marked active runs every AI run; with none active, the computer's own login does."""

    id: str = Field(default_factory=new_id, primary_key=True)
    name: str
    # Fernet-encrypted token or key. Never returned by the API, logged, written to a workspace or put on a command line.
    encrypted_token: str
    hint: str  # the token's last 4 characters, to tell accounts apart
    kind: str | None = None  # "token" (claude setup-token) or "api_key" (Anthropic Console); none = token
    active: bool = False
    created_at: datetime = Field(default_factory=utcnow)
    last_used_at: datetime | None = None


class LeadTask(SQLModel, table=True):
    """One small piece of an owner's request that the lead gave to one bot: the Tasks board."""

    id: int | None = Field(default=None, primary_key=True)
    project_id: str = Field(foreign_key="project.id", index=True)
    request: str  # the owner's message it came from, shortened
    title: str
    detail: str  # the brief the bot gets
    bot: str  # the bot's stage key
    # todo | doing | waiting (needs the owner: an answer or a review) | done | failed | cancelled
    status: str = "todo"
    note: str | None = None
    position: int = 0
    # The tasks it waits for (ids, comma-separated), when the lead planned them as a graph: "" waits for
    # nothing and may run beside the others. None: the older rule (one task of a request after another).
    depends_on: str | None = None
    created_at: datetime = Field(default_factory=utcnow)
    started_at: datetime | None = None
    finished_at: datetime | None = None


class OpenAIAccount(SQLModel, table=True):
    """An OpenAI account bots can run on (through the Codex CLI): an API key, or a ChatGPT
    subscription signed in with a device code into a Codex folder of its own."""

    id: str = Field(default_factory=new_id, primary_key=True)
    name: str
    # Fernet-encrypted API key ("" for a ChatGPT login). Never returned by the API, logged or put on a command line.
    encrypted_key: str
    hint: str  # the key's last 4 characters ("" for a ChatGPT login)
    kind: str | None = None  # "api_key" or "chatgpt"; none = api_key
    created_at: datetime = Field(default_factory=utcnow)
    last_used_at: datetime | None = None


class SourceDatabase(SQLModel, table=True):
    """An existing database the owner already has, read (never written) to design around in Stage 2."""

    project_id: str = Field(primary_key=True, foreign_key="project.id")
    provider: str  # supabase | neon | postgres
    # Fernet-encrypted connection string. Never returned by the API or written to the workspace.
    encrypted_url: str
    host: str
    database: str
    table_count: int
    connected_at: datetime = Field(default_factory=utcnow)


class GitHubConnection(SQLModel, table=True):
    """The owner's GitHub repository, where the generated website's code is saved (Stage 4 on)."""

    project_id: str = Field(primary_key=True, foreign_key="project.id")
    repo: str  # "owner/name"
    url: str
    # Fernet-encrypted token. Never returned by the API, written to the workspace or put on a command line.
    encrypted_token: str
    connected_at: datetime = Field(default_factory=utcnow)
    last_push_at: datetime | None = None
    last_commit: str | None = None
    last_error: str | None = None


class SourceRepo(SQLModel, table=True):
    """A GitHub repository the GitHub bot works on (copied into the workspace's repo/): the code the
    Code reviewer reads and the Bug fixer changes. Separate from GitHubConnection, which is where the
    generated website is saved."""

    project_id: str = Field(primary_key=True, foreign_key="project.id")
    repo: str  # "owner/name"
    url: str
    branch: str
    # Fernet-encrypted token. Never returned by the API, written to the workspace or put on a command line.
    encrypted_token: str
    can_push: bool = False
    # How approved changes go back (source_repo.SAVE_MODES): "pr" opens a pull request from a new branch
    # (also when empty), "push" commits straight to `branch`, "clone" never saves (a read-only copy).
    save_mode: str | None = None
    connected_at: datetime = Field(default_factory=utcnow)
    pulled_at: datetime | None = None
    pushed_at: datetime | None = None
    last_commit: str | None = None
    last_error: str | None = None
    last_pr_url: str | None = None  # the latest pull request Stackee opened


class PullRequest(SQLModel, table=True):
    """A pull request Stackee opened after the owner approved a bot's work (pull_requests.py). The owner
    merges it from the team chat once GitHub's checks pass and Stackee's code review has read it."""

    id: int | None = Field(default=None, primary_key=True)
    project_id: str = Field(index=True, foreign_key="project.id")
    source: str  # "repo" (the connected repository, SourceRepo) or "website" (site/, GitHubConnection)
    bot: str  # the bot whose work it is (its key); asking for changes sends them to it
    repo: str  # "owner/name"
    number: int
    url: str
    base: str
    head: str
    title: str
    state: str = "open"  # open | merged | closed
    head_sha: str | None = None
    mergeable: bool | None = None  # None while GitHub works it out
    merge_state: str | None = None  # GitHub's mergeable_state (clean, dirty, blocked, unstable, behind...)
    files: str | None = None  # JSON: [{name, status, additions, deletions}]
    checks: str | None = None  # JSON: {state: passing|failing|pending|none, runs: [{name, state}]}
    review: str | None = None  # JSON: {sha, state: reviewing|done|failed, verdict, summary, findings}
    fixing: bool = False  # the owner asked for changes: the bot's next save goes to this branch
    error: str | None = None
    created_at: datetime = Field(default_factory=utcnow)
    refreshed_at: datetime | None = None
    merged_at: datetime | None = None
    merged_sha: str | None = None


class VercelConnection(SQLModel, table=True):
    """The owner's own Vercel account, where Stage 5 puts the website online."""

    project_id: str = Field(primary_key=True, foreign_key="project.id")
    username: str
    # Fernet-encrypted access token. Never returned by the API, written to the workspace or logged.
    encrypted_token: str
    connected_at: datetime = Field(default_factory=utcnow)


class Deployment(SQLModel, table=True):
    """Stage 5: the website's place on Vercel and how the last attempt to put it online went."""

    project_id: str = Field(primary_key=True, foreign_key="project.id")
    vercel_project_id: str | None = None
    vercel_project_name: str | None = None
    url: str | None = None  # the live address, once online
    # idle | running | live | failed
    status: str = "idle"
    # JSON list of {key, label, status: pending|running|done|skipped|failed, detail}
    steps: str = "[]"
    error: str | None = None
    # Last lines of Vercel's build output when building failed, for Stackee to fix.
    build_log: str | None = None
    deployment_id: str | None = None
    started_at: datetime | None = None
    finished_at: datetime | None = None
    live_at: datetime | None = None
    # Fernet-encrypted: the website's login-signing secret (stable across deploys) and the
    # settings the owner filled in (JSON {NAME: value}).
    encrypted_auth_secret: str | None = None
    encrypted_settings: str | None = None
    # Whether the owner's first account was created in the live database.
    first_account_email: str | None = None
    # Set while the owner has taken the website offline (the Vercel project is paused).
    offline_at: datetime | None = None
    # Fingerprint of what the last successful attempt put online (code, settings, API address), to
    # tell when there are changes waiting to go online.
    online_hash: str | None = None
    # "UI + dedicated API": the API service's own Vercel project and live address.
    service_project_id: str | None = None
    service_url: str | None = None


class ApiServer(SQLModel, table=True):
    """"UI + dedicated API": the API running in Docker on a server the owner controls (instead of
    Vercel), and how the last attempt to put it there went. Only the API: the website is untouched."""

    project_id: str = Field(primary_key=True, foreign_key="project.id")
    # this_pc (Docker on the computer running Stackee, for trying it) | ssh (the owner's server, later)
    target: str = "this_pc"
    port: int = 4800  # where the API answers on that machine
    # After a change Stackee makes to the API, put the new version online by itself.
    auto_update: bool = True
    url: str | None = None
    # idle | running | live | failed | stopped
    status: str = "idle"
    steps: str = "[]"  # JSON list of {key, label, status, detail}, like Deployment.steps
    error: str | None = None
    log: str | None = None  # the last failed step's output, secrets removed
    files_hash: str | None = None  # the code that is online, to know when a change needs putting there
    reason: str | None = None  # why the last attempt started: "owner" | "change"
    # Fernet-encrypted token-signing secret, stable across updates so signed-in users stay signed in.
    encrypted_secret: str | None = None
    # target "ssh": the owner's server. Stackee signs in with its own key (never a password); the
    # owner adds ssh_public_key to the server once. The private key is Fernet-encrypted, never shown.
    ssh_host: str | None = None
    ssh_port: int | None = None
    ssh_user: str | None = None
    ssh_public_key: str | None = None
    encrypted_ssh_key: str | None = None
    # The server's own key, remembered on the first connection: a different one later is refused.
    ssh_host_key: str | None = None
    # The first login made in the database by the API's production script (the same one the live
    # website shows; its password is kept with the website's settings, encrypted).
    first_account_email: str | None = None
    # The last after-deploy test of the live address (smoke.py), as JSON.
    smoke: str | None = None
    started_at: datetime | None = None
    finished_at: datetime | None = None
    live_at: datetime | None = None


class DatabaseConnection(SQLModel, table=True):
    """Where a project's finished website stores its data: a database the owner controls."""

    project_id: str = Field(primary_key=True, foreign_key="project.id")
    # supabase | neon | postgres
    provider: str
    # Fernet-encrypted connection string. Never returned by the API or written to the workspace.
    encrypted_url: str
    host: str
    database: str
    username: str
    server_version: str
    table_count: int
    tested_at: datetime = Field(default_factory=utcnow)


if settings.database_url.startswith("sqlite:///"):
    from pathlib import Path

    Path(settings.database_url.removeprefix("sqlite:///")).parent.mkdir(parents=True, exist_ok=True)

engine = create_engine(settings.database_url, connect_args={"check_same_thread": False})


def init_db() -> None:
    SQLModel.metadata.create_all(engine)
    add_missing_columns()
    # The Chief's one settings row, made here before anything else starts: on a new database the
    # background watchers (Telegram, check-ins, the inbox, the nightly tidy-up) would each make it at
    # the same moment, and all but one would fail.
    with Session(engine) as session:
        if session.get(ChiefSettings, 1) is None:
            session.add(ChiefSettings(id=1))
            session.commit()


def add_missing_columns() -> None:
    """create_all never changes an existing table: add new optional columns to databases made before them."""
    from sqlalchemy import inspect, text

    inspector = inspect(engine)
    with engine.begin() as connection:
        for table in SQLModel.metadata.sorted_tables:
            if not inspector.has_table(table.name):
                continue
            have = {c["name"] for c in inspector.get_columns(table.name)}
            for column in table.columns:
                if column.name in have:
                    continue
                kind = column.type.compile(dialect=engine.dialect)
                if column.nullable:
                    connection.execute(text(f'ALTER TABLE "{table.name}" ADD COLUMN "{column.name}" {kind}'))
                    continue
                # A required column with a plain default (e.g. `str = ""`): existing rows get the default.
                default = getattr(column.default, "arg", None)
                if isinstance(default, (str, int, float, bool)) and not callable(default):
                    literal = column.type.literal_processor(dialect=engine.dialect)
                    value = literal(default) if literal else repr(default)
                    connection.execute(text(f'ALTER TABLE "{table.name}" ADD COLUMN "{column.name}" {kind} NOT NULL DEFAULT {value}'))


def get_session():
    with Session(engine) as session:
        yield session


class LibrarySkill(SQLModel, table=True):
    """A skill in the owner's library (skill_library.py): installed once, every bot can use it,
    unless a bot's settings turn it off. Written by the owner, or saved from a suggested playbook."""

    id: str = Field(default_factory=new_id, primary_key=True)
    name: str  # lower-case-with-dashes, as in its SKILL.md front matter
    description: str
    body: str  # the whole SKILL.md
    enabled: bool = True
    source: str = "you"  # you | playbook
    created_at: datetime = Field(default_factory=utcnow)
    updated_at: datetime = Field(default_factory=utcnow)


class PlaybookSuggestion(SQLModel, table=True):
    """A procedure Stackee saw the bots repeat in recent runs, drafted as a skill for the owner to
    read, edit and save (never installed by itself)."""

    id: str = Field(default_factory=new_id, primary_key=True)
    name: str
    description: str
    body: str
    why: str = ""  # what it saw repeated, in plain words
    seen_in: str = ""  # JSON list of "Project: bot" labels
    status: str = "new"  # new | saved | dismissed
    created_at: datetime = Field(default_factory=utcnow)


class Connector(SQLModel, table=True):
    """A service the owner set up once on the Connections page (an MCP server: remote by URL, or a
    command run on this computer). Bots don't hold services: the owner attaches a connector to a bot
    in its settings (team view "connectors": bot key -> connector ids)."""

    id: str = Field(primary_key=True)
    name: str
    brand: str | None = None  # a well-known service's logo (notion, linear, ...)
    transport: str  # http | sse | stdio
    url: str = ""
    command: str = ""
    keys: str = "[]"  # JSON list of the key names its token(s) travel in
    # Fernet-encrypted JSON {key name: value}. Never returned by the API, logged, written to a
    # workspace or put on a command line: values reach a run as environment variables only.
    encrypted_values: str = ""
    # A service the owner signed in to (service_signin): Fernet-encrypted JSON of Stackee's registration
    # with it and the tokens. Never returned by the API; a run gets the token as an environment variable.
    encrypted_oauth: str = ""
    created_at: datetime = Field(default_factory=utcnow)
    updated_at: datetime = Field(default_factory=utcnow)


class Automation(SQLModel, table=True):
    """Work a bot does on a schedule (automations.py): at each time, the instruction goes to the bot
    through the project's lead chat, as if the owner had @mentioned it, and its reply lands there."""

    id: str = Field(default_factory=new_id, primary_key=True)
    project_id: str = Field(index=True)
    bot: str  # the bot's key on that project's team
    name: str
    instruction: str
    repeat: str = "daily"  # hours | daily | weekdays | weekly | monthly | once | when (triggers.py)
    at_time: str = "09:00"  # HH:MM, in tz
    days: str = "[]"  # weekly: JSON list of weekdays, 0 = Monday
    every_hours: int = 1  # hours: every this many hours, from at_time
    month_day: int = 1  # monthly: this day of the month (1-28)
    on_date: str = ""  # once: YYYY-MM-DD
    tz: str = "UTC"  # the owner's time zone (IANA name), for at_time and the days
    enabled: bool = True
    next_at: datetime | None = Field(default=None, index=True)  # UTC
    history: str = "[]"  # JSON list, latest first: {at, status: sent|skipped|missed|failed, note}
    trigger: str = ""  # repeat "when": JSON {source: gmail|calendar|telegram, connectors, match, event, minutes}
    trigger_state: str = "{}"  # triggers.py's own: what it has seen, events waiting for the bot
    created_at: datetime = Field(default_factory=utcnow)
    updated_at: datetime = Field(default_factory=utcnow)


class MemoryNote(SQLModel, table=True):
    """One note in a project's shared memory (memory.py): a lasting decision, business fact or owner
    preference the whole team should know. The lead keeps them; docs/memory.md is their copy for the bots."""

    id: int | None = Field(default=None, primary_key=True)
    project_id: str = Field(index=True)
    kind: str = "decision"  # decision | fact | preference
    text: str
    source: str = ""  # who settled it: "Owner", "Lead" or a bot's name
    created_at: datetime = Field(default_factory=utcnow)
    updated_at: datetime = Field(default_factory=utcnow)


class ChiefMessage(SQLModel, table=True):
    """One line of the owner's chat with the Chief (chief.py), the bot over every project."""

    id: int | None = Field(default=None, primary_key=True)
    role: str  # "user" (the owner) or "chief"
    content: str
    # The Chief's cards under its words (JSON list): actions waiting for the owner's OK, and links.
    cards: str | None = None
    # Files the owner attached (JSON list of {file, name, kind}), kept in the Chief's files folder.
    files: str | None = None
    # Where the owner wrote it from when not the Chief's chat ("telegram", gateway.py): its answer goes back there.
    via: str = ""
    created_at: datetime = Field(default_factory=utcnow)


class InboxEvent(SQLModel, table=True):
    """One message that reached Stackee from outside (gateway.py), saved before anything acts on it."""

    id: int | None = Field(default=None, primary_key=True)
    source: str  # "telegram"
    sender: str  # the chat's id
    sender_name: str = ""
    text: str
    status: str = "new"  # new | routed (to the Chief) | paired | ignored (not the owner, or not text)
    created_at: datetime = Field(default_factory=utcnow)


class OwnerServer(SQLModel, table=True):
    """A server of the owner's that their Server bot works on (server_bot.py). Stackee signs in with its
    own key (never a password): the owner adds `public_key` to the account's ~/.ssh/authorized_keys once.
    The private key is Fernet-encrypted and never shown."""

    id: str = Field(default_factory=new_id, primary_key=True)
    name: str
    host: str
    port: int = 22
    user: str
    public_key: str = ""
    encrypted_key: str = ""
    host_key: str | None = None  # the server's own key, remembered on the first connection
    created_at: datetime = Field(default_factory=utcnow)


class ServerCommand(SQLModel, table=True):
    """One command a bot asked to run on the owner's server (server_bot.py). Nothing runs until the owner
    allows it; Stackee itself runs it then, so a bot can't run anything on its own."""

    id: int | None = Field(default=None, primary_key=True)
    server_id: str = Field(index=True)
    project_id: str = ""  # the bot's project ("" for the Chief)
    bot: str = ""
    command: str
    why: str = ""
    risk: str = "read"  # read | change | sudo (sudo and docker: full control of the server)
    timeout: int = 120  # seconds it may run once allowed
    # asking | running | done | failed | denied | expired (no answer) | refused (never allowed) | stopped
    status: str = Field(default="asking", index=True)
    exit_code: int | None = None
    output: str = ""  # the end of its output, secrets removed
    answered_via: str = ""  # stackee | telegram
    asked_at: datetime = Field(default_factory=utcnow)
    answered_at: datetime | None = None
    finished_at: datetime | None = None


class ErpSystem(SQLModel, table=True):
    """A project's ERP (erp.py): an ERPNext that Stackee runs for it in Docker on this PC ("local"), or the
    owner's own ERPNext that they connected ("own"). Passwords and API keys are kept encrypted."""

    project_id: str = Field(primary_key=True)
    kind: str = "local"  # local | own
    url: str = ""  # where the owner opens it (and Stackee talks to it)
    # starting | ready | failed | stopped (local only: Stackee stopped its containers)
    status: str = Field(default="starting", index=True)
    step: str = ""  # what it's doing now, in plain words
    error: str = ""
    company: str = ""
    country: str = ""
    currency: str = ""
    fy_start: str = ""  # the financial year's first day (YYYY-MM-DD), for the first-run setup
    port: int | None = None  # local: the port on this PC
    encrypted_admin_password: str = ""  # local: the Administrator's password (the owner's own login)
    encrypted_db_password: str = ""  # local: the database's root password
    bot_user: str = ""  # the ERPNext user the bots work as (they can never submit)
    encrypted_bot_key: str = ""  # "key:secret" of bot_user
    encrypted_owner_key: str = ""  # "key:secret" Stackee submits with, only after the owner approves
    created_at: datetime = Field(default_factory=utcnow)
    updated_at: datetime = Field(default_factory=utcnow)


class ErpRequest(SQLModel, table=True):
    """A draft in the project's ERP that a bot asked the owner to approve (erp.py). Stackee submits it
    only when the owner approves: no bot can make an entry final."""

    id: int | None = Field(default=None, primary_key=True)
    project_id: str = Field(index=True)
    bot: str = ""
    doctype: str
    docname: str
    summary: str = ""  # read from the draft itself, not written by the bot
    why: str = ""  # the bot's note, in plain words
    party: str = ""
    amount: float | None = None
    currency: str = ""
    # asking | submitting | done | failed | declined | gone (the draft was changed or deleted meanwhile)
    status: str = Field(default="asking", index=True)
    result: str = ""
    modified: str = ""  # the draft's "modified" when asked: a draft changed after that is asked again
    asked_at: datetime = Field(default_factory=utcnow)
    answered_at: datetime | None = None


class SendRequest(SQLModel, table=True):
    """A message a bot wants to send for the owner (send_gate.py): the exact call to the service. Stackee makes
    it only when the owner approves, once: no bot can send anything itself."""

    id: int | None = Field(default=None, primary_key=True)
    project_id: str = Field(index=True)  # the bot's project ("chief" for the Chief)
    bot: str = ""
    ref: str  # which of the bot's services (a connector's id)
    service: str = ""  # its name, as the owner gave it
    account: str = ""  # which account it was signed in with then (a fingerprint): another one never sends it
    tool: str
    args: str = "{}"  # JSON: everything in the message, as it will go out
    why: str = ""  # the bot's sentence for the owner
    # asking | sending | sent | failed | declined | unsure (it may have gone out: never repeated on its own)
    status: str = Field(default="asking", index=True)
    result: str = ""
    can_retry: bool = False  # it certainly never left: the owner may approve it again
    closed: bool = False  # the owner read how it went
    answered_via: str = ""  # stackee | words | telegram
    asked_at: datetime = Field(default_factory=utcnow)
    answered_at: datetime | None = None
    finished_at: datetime | None = None


class ChiefSettings(SQLModel, table=True):
    """The Chief's own settings (one row): its name, the owner's instructions for it, its skills, and the
    summary that a compact leaves of its older conversation."""

    id: int = Field(default=1, primary_key=True)
    name: str = "Chief"
    instructions: str = ""
    skills: str = "[]"  # JSON list of {id, name, description, body, enabled}: SKILL.md files of its own
    library_off: str = "[]"  # JSON list of the owner's library skills (ids) the Chief doesn't use
    summary: str = ""  # what a compact kept of the conversation up to summary_upto
    summary_upto: int = 0  # the last message id the summary covers
    # Its switches: {"web": bool, "browser": bool, "connectors": [ids of the owner's services it may use]}.
    tools: str = "{}"
    # The model it answers with (a Claude alias: fable, opus, sonnet, haiku) and how hard it thinks.
    model: str = "sonnet"
    effort: str = "medium"
    # The setup page after signing in (accounts, GitHub, channels) was finished or skipped: it shows once.
    setup_done: bool = False
    # What reaches the owner and when (owner_inbox.py), JSON: {"on", "at": "HH:MM", "tz", "last_day",
    # "last_at", "seen": {item: first seen}, "pinged": [items told at once]}.
    brief: str = "{}"
    # The nightly memory tidy-up (dreaming.py), JSON: {"day", "at", "changed", "log": [what it changed]}.
    dreamt: str = "{}"
    # The owner's phone (gateway.py), JSON: the paired Telegram chat, what reaches it, quiet hours, held alerts.
    phone: str = "{}"
    # The Chief's check-in now and then (checkin.py), JSON: on, how often, the owner's hours, their checklist.
    checkin: str = "{}"
    updated_at: datetime = Field(default_factory=utcnow)


class ChiefNote(SQLModel, table=True):
    """Something the Chief keeps for every project: an owner preference or fact (their language, the team
    they usually start with). A project's own decisions stay in its MemoryNote rows."""

    id: int | None = Field(default=None, primary_key=True)
    text: str
    created_at: datetime = Field(default_factory=utcnow)
