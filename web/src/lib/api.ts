/** Opened on a public address (not this computer or the SSH tunnel): Caddy serves the API on the
 * same address, and website previews through PREVIEW_PORT (deploy/Caddyfile). */
export const PUBLIC =
  typeof window !== "undefined" && !["localhost", "127.0.0.1", "[::1]"].includes(window.location.hostname);

export const API_URL = PUBLIC ? "" : (process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:8001");

/** Opened on the Cloudflare tunnel link: where previews are (their own link) and a one-minute
 * ticket that signs the preview link in (backend/app/access.py). Both null anywhere else. */
export interface PreviewAccess {
  origin: string | null;
  ticket: string | null;
  /** The previews' own APIs (their docs) have a third link, with its own ticket. */
  api_origin?: string | null;
  api_ticket?: string | null;
}

/** A website preview's address in the browser: http://localhost:<port> as it is, through the
 * preview port when Stackee is opened on a public address, or through the preview link (with a
 * ticket) when it is opened on the tunnel link. */
export function previewAddress(url: string, path = "/", access?: PreviewAccess | null): string {
  const page = path.startsWith("/") ? path : `/${path}`;
  const local = /^http:\/\/localhost:(\d+)\/?$/.exec(url);
  if (!PUBLIC || !local) return `${url}${page}`;
  if (access?.origin && access.ticket) {
    const next = encodeURIComponent(`/__preview/${local[1]}${page}`);
    return `${access.origin}/__gagesite/enter?ticket=${encodeURIComponent(access.ticket)}&next=${next}`;
  }
  const port = process.env.NEXT_PUBLIC_PREVIEW_PORT || "9022";
  return `${window.location.protocol}//${window.location.hostname}:${port}/__preview/${local[1]}${page}`;
}

/** A preview's own API (http://localhost:4100) as this browser can open it, like previewAddress. */
export function apiAddress(url: string, path = "/", access?: PreviewAccess | null): string {
  const page = path.startsWith("/") ? path : `/${path}`;
  const local = /^http:\/\/localhost:(\d+)\/?$/.exec(url);
  if (!PUBLIC || !local) return `${url.replace(/\/$/, "")}${page}`;
  if (access?.api_origin && access.api_ticket) {
    const next = encodeURIComponent(`/__api/${local[1]}${page}`);
    return `${access.api_origin}/__gagesite/enter?ticket=${encodeURIComponent(access.api_ticket)}&next=${next}`;
  }
  const port = process.env.NEXT_PUBLIC_API_PORT || "9023";
  return `${window.location.protocol}//${window.location.hostname}:${port}/__api/${local[1]}${page}`;
}

/** What to show for a preview's API address: its public link when there is one. */
export function apiLabel(url: string, access?: PreviewAccess | null): string {
  const base = access?.api_origin && PUBLIC ? access.api_origin : url;
  return `${base.replace(/^https?:\/\//, "").replace(/\/$/, "")}/api/v1`;
}


export type StageStatus = "locked" | "active" | "approved";

export interface Project {
  id: string;
  name: string;
  created_at: string;
  /** The website's address while it is online; only in the project list. */
  live_url?: string | null;
  /** The folder on this computer the project lives in, when Stackee runs locally and one was picked. */
  folder?: string | null;
  /** The bots wired on its team canvas, in order; only in the project list. Empty: no team yet. */
  team?: { key: string; name: string }[];
  /** The lead or a bot on its team is waiting for the owner; only in the project list. */
  needs_you?: boolean;
}

/** Stackee running on your own computer: projects can live in folders you pick on it. */
export interface LocalInfo {
  local_folders: boolean;
  projects_root: string | null;
  /** A free folder for a project with the name asked about. */
  suggested: string | null;
  /** A friend's online Stackee on the hub's server: no folders here; "Connect your PC" for one. */
  hosted?: boolean;
}

export interface StageInfo {
  key: string;
  order: number;
  title: string;
  description: string;
  implemented: boolean;
  status: StageStatus;
  approved_at: string | null;
}

export interface ProjectDetail {
  project: Project;
  stages: StageInfo[];
  active_run: { id: string; stage_key: string } | null;
  /** Every run in progress: bots with no line between them can work at the same time. */
  active_runs?: { id: string; stage_key: string }[];
  kind?: ProjectKind;
  /** A landing page whose short brief isn't filled in yet. */
  brief_needed?: boolean;
  /** Stages a landing page's brief stood in for. */
  handled_by_brief?: string[];
  /** Bots the owner made on the team view, with their stage's status (they run like the stages). */
  bots?: { key: string; status: StageStatus; approved_at: string | null; name: string; does: string; color?: string; icon?: string }[];
  /** False when the team has only bots the owner made: the website's steps don't apply. */
  website?: boolean;
}

/** One item on a custom bot's task board: a finding, a task, a feature... */
export interface BotItem {
  id: string;
  title: string;
  kind: string;
  status: "open" | "doing" | "done" | "wont_do";
  priority: "high" | "medium" | "low";
  file: string;
  line: number | null;
  details: string;
  steps: string;
  note: string;
  source: string;
}

/** The GitHub repository the owner connected for their bots (never the token). */
export interface RepoInfo {
  connected: boolean;
  repo: string | null;
  url: string | null;
  branch: string | null;
  can_push: boolean;
  cloned: boolean;
  changes: string[];
  change_count: number;
  pulled_at: string | null;
  pushed_at: string | null;
  last_commit: string | null;
  last_error: string | null;
  /** How approved changes go back: a pull request from a new branch, a push to the branch, or never. */
  save_mode: RepoSaveMode;
  last_pr_url: string | null;
}
export type RepoSaveMode = "pr" | "push" | "clone";

/** The branch chip under the lead chat: the repository's branches and its recent saves, from GitHub. */
export interface RepoBranches {
  connected: boolean;
  repo: string | null;
  url: string | null;
  /** The branch the team works on (bots' copies are made from it; pull requests go into it). */
  branch: string | null;
  /** The team's branch first, then the bots' open pull-request branches, then the rest. */
  branches: { name: string; current: boolean; bot: string | null; pr_url: string | null }[];
  recent: { sha: string; short: string; message: string; author: string; date: string | null; url: string; bot: string | null }[];
  /** GitHub couldn't be read: the team's branch still shows. */
  error: string | null;
}

/** What a bot the owner made has produced: its report, its task board, and its GitHub state. */
/** For the lead's chat: whether one press puts the website online, and whether it's going now. */
export interface DeployQuick {
  /** Ship Bot finished getting the website ready. */
  ready: boolean;
  status: string;
  url: string | null;
  /** What still needs the owner in Ship Bot's panel, or null: "Go online" starts it right away. */
  blocker: string | null;
  /** "accounts": the blocker is an account to connect (GitHub, Vercel, the database), done right in the chat. */
  need?: "accounts" | null;
  /** Online already, with changes made since that aren't online yet. */
  changes?: boolean;
}

export interface BotImage {
  file: string;
  path: string;
  prompt: string;
  size: string;
  quality: string;
  model: string;
  created_at: string;
  /** The file's time: part of its address, so a replaced image isn't shown from the browser's cache. */
  version?: number;
}

/** A bot's own browser ("Use a browser"), for its live view. */
export interface BotBrowser {
  open: boolean;
  url?: string;
  title?: string;
  tabs?: number;
  running: boolean;
  /** What the bot is waiting for the owner to do in it. */
  ask: {
    id: string;
    kind: "take_over" | "approve";
    message: string;
    asked_at: string;
    /** The owner chose to sign in in a normal window on their screen: open, or it couldn't open. */
    window?: "open" | "failed";
  } | null;
  /** The owner may click and type in it: the bot handed it over, or isn't running. */
  can_control: boolean;
  /** It can open as a normal window on the owner's screen (Stackee runs on a computer with one). */
  can_window?: boolean;
  steps: { at: string; text: string }[];
  problem: string | null;
  sites: string[];
}

export type BrowserInput =
  | { kind: "click"; x: number; y: number }
  | { kind: "scroll"; x: number; y: number; dy: number }
  | { kind: "type" | "key" | "go"; text: string }
  | { kind: "back" };

export interface BotArtifact {
  ready: boolean;
  /** A save to GitHub waits: it can be approved even if its board is still a draft. */
  approvable?: boolean;
  errors: string[];
  summary: string;
  items: BotItem[];
  counts: Record<BotItem["status"], number>;
  report: string;
  updated_at: number | null;
  tools: Record<string, boolean>;
  /** Images it made with "Generate images", newest first, each with the prompt it came from. */
  images?: BotImage[];
  /** "Generate images" is on but can't work: why, in plain words. */
  image_problem?: string | null;
  /** "Use a browser" is on but can't work on this computer: why, in plain words. */
  browser_problem?: string | null;
  repo: RepoInfo | null;
  /** A save to GitHub waiting: one commit, or several in order (`grouped`). */
  push: {
    message: string;
    summary: string;
    commits?: { message: string; files: string[] }[];
    grouped?: boolean;
    problems?: string[];
  } | null;
}

export interface Message {
  id: number;
  /** "queued": the owner's message waiting for the bot to finish (sent to it then). */
  role: "user" | "assistant" | "error" | "queued";
  content: string;
  created_at: string;
  /** Files the owner attached: a JSON list of ChatFile (null when none). */
  attachments?: string | null;
  /** An AI reply's work in order (JSON of ReplyStep[]); older replies have none. */
  steps?: string | null;
  /** In a bot's chat: "lead" when the lead wrote it (a task, a follow-up), not the owner. */
  author?: "lead" | null;
}

/** One piece of an AI reply: something it wrote, a tool it used, or (team builds) who wrote it. */
export type ReplyStep =
  | { t: "text"; text: string }
  | { t: "tool"; name: string; summary: string }
  | { t: "label"; text: string; task?: string; role?: string; lane?: string }
  /** The images a bot saved in its folder during the run (made or replaced), shown under its answer. */
  | { t: "images"; bot: string; files: { file: string; version?: number }[] };

export function messageSteps(message: Message): ReplyStep[] {
  if (!message.steps) return [];
  try {
    const steps = JSON.parse(message.steps);
    return Array.isArray(steps) ? steps : [];
  } catch {
    return [];
  }
}

/** A file attached to a chat message (a screenshot, PDF, text or Office file). */
export interface ChatFile {
  /** Its stored name: what the message refers to and the address it is shown from. */
  file: string;
  /** The name the owner's file had. */
  name: string;
  kind: "image" | "pdf" | "text" | "word" | "slides" | "reference" | string;
  size?: number;
  /** A reference document (kind "reference"): the bot that made it, by stage key and name. */
  stage?: string;
  from?: string;
}

/** A message's reference documents: earlier bots' finished work the lead attached to a task. */
export const isReference = (f: ChatFile) => f.kind === "reference";

export function messageFiles(message: Message): ChatFile[] {
  if (!message.attachments) return [];
  try {
    const files = JSON.parse(message.attachments);
    return Array.isArray(files) ? files : [];
  } catch {
    return [];
  }
}

export interface Scope {
  status: "draft" | "ready";
  business: {
    name: string;
    industry: string;
    description: string;
    location: string;
    target_customers: string[];
    goals: string[];
    languages: string[];
  };
  site_type: string;
  /** What kind of website (research-lab, portfolio, personal-tool...): decides what to show first. */
  site_category?: string;
  site_categories?: string[];
  roles: { name: string; description: string }[];
  /** `type`: landing, content, listing, detail, chat, dashboard, form, docs, account, admin or auth. */
  pages: {
    name: string;
    path: string;
    purpose: string;
    type?: string;
    roles: string[];
    sections: string[];
  }[];
  features: {
    id: string;
    name: string;
    description: string;
    priority: "must" | "should" | "could";
    roles: string[];
    pages: string[];
    done_when?: string[];
  }[];
  entities: { name: string; description: string; fields: string[] }[];
  integrations: string[];
  /** Keys and settings the website reads (names only; values live in Keys & settings). */
  keys?: {
    name: string;
    purpose: string;
    secret: boolean;
    required: boolean;
  }[];
  branding: { tone: string; colors: string[]; style_notes: string };
  assumptions: string[];
  open_questions: string[];
  // The business side (project brief). Optional: plans written before it existed have none.
  brief?: ScopeBrief;
  business_rules?: string[];
  /** What this version deliberately won't do, so nobody assumes it. */
  not_doing?: string[];
  content_checklist?: ContentItem[];
  compliance?: { item: string; why: string }[];
  /** The real details that go on the website, collected in the chat. */
  details?: ScopeDetails;
  // How people use the site: read by the database, design and build stages.
  permissions?: { action: string; roles: string[] }[];
  flows?: ScopeFlow[];
  lifecycles?: ScopeLifecycle[];
  notifications?: {
    name: string;
    to: string;
    when: string;
    channel: "email" | "screen" | "sms" | "kakao";
  }[];
  /** Claude's advice on whether the site needs a database at all. */
  data_storage?: {
    needs_database: boolean | null;
    why: string;
    /** Where the owner's information lives today. */
    existing?: "" | "database" | "spreadsheets" | "other";
  };
  /** Whether other programs may fetch (or send) the data: built as an API with access keys in Stage 4. */
  program_access?: {
    needed: boolean | null;
    why: string;
    users?: string[];
    reads?: string[];
    writes?: string[];
  };
  /** A website the owner linked: their own (rebuilt closely) or one they like (ideas only). */
  existing_site?: { url: string; owned: boolean | null; keep: string };
}

/** A document the owner uploaded in Stage 1 for Claude to read (menu, price list, brochure...). */
export interface SourceDoc {
  file: string;
  kind: "pdf" | "word" | "slides" | "image" | "text" | "other" | "link";
  size: number;
  /** Word/PowerPoint only: whether a readable text copy could be made. */
  text_ready: boolean | null;
  /** A website Stackee read from a link: its address and page title. */
  url?: string;
  title?: string;
}

/** A spreadsheet sheet that feeds a table (or is not imported). */
export interface DataSourceInfo {
  file: string;
  sheet: string;
  rows: number | null;
  /** False once the uploaded file has been deleted (after the design step). */
  available: boolean;
  notes: string;
}

export interface DataOverview {
  database: { connected: boolean; provider: string | null; error?: string };
  tables: {
    name: string;
    label: string;
    description: string;
    db_rows: number | null;
    sources: DataSourceInfo[];
  }[];
  not_imported: DataSourceInfo[];
  issues: { severity: "info" | "warning"; message: string }[];
}

export type ImportSource = {
  kind: "file" | "upload" | "db";
  file: string;
  sheet: string;
};

export interface ImportSheet {
  name: string;
  rows: number;
  columns: string[];
}

export interface ImportFile {
  id: string;
  name: string;
  sheets: ImportSheet[];
}

export interface ImportJob {
  table: string;
  status: "running" | "done" | "failed";
  total: number;
  added: number;
  skipped: number;
  error: string | null;
  seconds: number;
}

export interface ImportSources {
  uploads: ImportFile[];
  existing: {
    label: string;
    tables: { name: string; rows: number; columns: string[] }[] | null;
  } | null;
  job: ImportJob | null;
}

export interface ImportColumn {
  name: string;
  label: string;
  hint: string;
  kind: string;
  required: boolean;
  /** Filled in by Stackee when left empty: a new id, or the current time. */
  auto: "" | "id" | "now";
  has_default: boolean;
  primary: boolean;
  unique: boolean;
  choices: string[];
  references: {
    table: string;
    column: string;
    match_options?: string[];
  } | null;
  secret: boolean;
}

export interface ImportMapping {
  column: string;
  from: string | null;
  value: string | null;
  match: string | null;
}

export interface ImportPlan {
  table: { name: string; label: string };
  columns: ImportColumn[];
  source_columns: string[];
  samples: Record<string, (string | number | boolean | null)[]>;
  rows: number;
  mapping: ImportMapping[];
}

export interface ImportCheck {
  total: number;
  ready: number;
  invalid: number;
  duplicates_file: number;
  duplicates_db: number;
  problems: {
    column: string;
    label: string;
    reason: string;
    count: number;
    rows: number[];
  }[];
  sample: Record<string, string | number | boolean | null>[];
  columns: string[];
}

export interface DataPage {
  columns: string[];
  rows: (string | number | boolean | null)[][];
  total: number;
}

export interface ScopeDetails {
  phone: string;
  email: string;
  address: string;
  hours: { days: string; time: string }[];
  links: { name: string; url: string }[];
  legal_name: string;
  representative: string;
  registration_number: string;
  domain: string;
  /** Business-specific details (shipping fee, stylists...), with a hint on what is needed. */
  other: { label: string; value: string; hint: string }[];
  /** Standard fields that don't apply to this business (e.g. no address for an online shop). */
  not_needed: string[];
}

export interface ScopeFlow {
  id: string;
  name: string;
  role: string;
  goal: string;
  features: string[];
  steps: { actor: string; page: string; action: string; result: string }[];
  problems: { when: string; then: string }[];
}

export interface ScopeLifecycle {
  thing: string;
  states: { name: string; meaning: string }[];
  changes: { from: string; to: string; trigger: string }[];
}

/**
 * Claude rewrites the plan file while it works, so a draft can be half-written or miss keys.
 * Fill every list and object with a default, so the plan view never breaks on a gap.
 */
export function normalizeScope(raw: Partial<Scope>): Scope {
  const list = <T>(value: unknown): T[] =>
    Array.isArray(value) ? (value as T[]) : [];
  const text = (value: unknown) => (typeof value === "string" ? value : "");
  const business = (raw.business ?? {}) as Partial<Scope["business"]>;
  const branding = (raw.branding ?? {}) as Partial<Scope["branding"]>;
  return {
    ...raw,
    status: raw.status === "ready" ? "ready" : "draft",
    business: {
      name: text(business.name),
      industry: text(business.industry),
      description: text(business.description),
      location: text(business.location),
      target_customers: list(business.target_customers),
      goals: list(business.goals),
      languages: list(business.languages),
    },
    site_type: text(raw.site_type),
    site_category: text(raw.site_category),
    roles: list(raw.roles),
    pages: list(raw.pages),
    features: list<Scope["features"][number]>(raw.features).map((f) => ({
      ...f,
      roles: list(f.roles),
      pages: list(f.pages),
      done_when: list(f.done_when),
    })),
    entities: list<Scope["entities"][number]>(raw.entities).map((e) => ({
      ...e,
      fields: list(e.fields),
    })),
    integrations: list(raw.integrations),
    keys: list(raw.keys),
    branding: {
      tone: text(branding.tone),
      colors: list(branding.colors),
      style_notes: text(branding.style_notes),
    },
    assumptions: list(raw.assumptions),
    open_questions: list(raw.open_questions),
    brief: {
      main_action: raw.brief?.main_action,
      goals: list(raw.brief?.goals),
      customers: list<{ name: string; needs: string[] }>(
        raw.brief?.customers,
      ).map((c) => ({ ...c, needs: list(c.needs) })),
      value: raw.brief?.value && {
        proposition: text(raw.brief.value.proposition),
        revenue: list(raw.brief.value.revenue),
        saves: list(raw.brief.value.saves),
        competitors: list(raw.brief.value.competitors),
      },
      running: raw.brief?.running && {
        updates: list(raw.brief.running.updates),
        monthly_cost: text(raw.brief.running.monthly_cost),
        notes: text(raw.brief.running.notes),
      },
      economics: raw.brief?.economics && {
        costs: list(raw.brief.economics.costs),
        expected_return: text(raw.brief.economics.expected_return),
        payback: text(raw.brief.economics.payback),
        basis: text(raw.brief.economics.basis),
      },
      discovery: list(raw.brief?.discovery),
      launch: {
        owner_time: list(raw.brief?.launch?.owner_time),
        timeline: list(raw.brief?.launch?.timeline),
      },
    },
    business_rules: list(raw.business_rules),
    not_doing: list<unknown>(raw.not_doing).map(text).filter(Boolean),
    content_checklist: list<Partial<ContentItem>>(raw.content_checklist).map(
      (c) => {
        const name = `${text(c.item)} ${text(c.detail)}`;
        return {
          item: text(c.item),
          detail: text(c.detail),
          status:
            c.status === "provided" || c.status === "placeholder"
              ? c.status
              : "needed",
          // Older plans have no kind: spot logos and photos by name.
          kind:
            c.kind ??
            (/logo|photo|image|picture|사진|로고|이미지/i.test(name)
              ? "image"
              : "info"),
          files: list(c.files),
          sample_keywords: text(c.sample_keywords),
          samples: list(c.samples),
        };
      },
    ),
    compliance: list(raw.compliance),
    permissions: list<{ action: string; roles: string[] }>(raw.permissions).map(
      (p) => ({ ...p, roles: list(p.roles) }),
    ),
    flows: list<ScopeFlow>(raw.flows).map((f) => ({
      ...f,
      role: text(f.role),
      goal: text(f.goal),
      features: list(f.features),
      steps: list(f.steps),
      problems: list(f.problems),
    })),
    lifecycles: list<ScopeLifecycle>(raw.lifecycles).map((l) => ({
      ...l,
      states: list(l.states),
      changes: list(l.changes),
    })),
    notifications: list(raw.notifications),
    details: {
      phone: text(raw.details?.phone),
      email: text(raw.details?.email),
      address: text(raw.details?.address),
      hours: list(raw.details?.hours),
      links: list(raw.details?.links),
      legal_name: text(raw.details?.legal_name),
      representative: text(raw.details?.representative),
      registration_number: text(raw.details?.registration_number),
      domain: text(raw.details?.domain),
      other: list<{ label: string; value: string; hint: string }>(
        raw.details?.other,
      ).map((o) => ({
        label: text(o.label),
        value: text(o.value),
        hint: text(o.hint),
      })),
      not_needed: list(raw.details?.not_needed),
    },
  };
}

export interface ScopeBrief {
  main_action?: { label: string; why: string };
  goals?: { goal: string; measure: string }[];
  customers?: { name: string; needs: string[] }[];
  value?: {
    proposition: string;
    revenue: string[];
    saves: string[];
    competitors: string[];
  };
  running?: { updates: string[]; monthly_cost: string; notes: string };
  economics?: {
    costs: {
      item: string;
      amount: string;
      period: "once" | "month" | "year";
    }[];
    expected_return: string;
    payback: string;
    basis: string;
  };
  discovery?: { channel: string; action: string }[];
  launch?: {
    owner_time: { task: string; time: string }[];
    timeline: { step: string; when: string; who: string }[];
  };
}

export interface ContentItem {
  item: string;
  detail: string;
  status: "needed" | "provided" | "placeholder";
  kind: "image" | "text" | "info";
  /** The owner's uploads for an image item (in brand/). */
  files: string[];
  /** English search words for sample photos, e.g. "cafe,latte". */
  sample_keywords: string;
  /** Sample photos the owner chose to use for now (found by the backend, with credits). */
  samples: { url: string; thumb: string; credit: string }[];
}

export interface ScopeArtifact {
  exists: boolean;
  data: Scope | null;
  markdown: string | null;
  errors: string[];
  /** Claude considers the plan complete. */
  ready: boolean;
  /** The only things that block approval; everything else can be finished later. */
  required?: { key: string; label: string; done: boolean }[];
  approvable?: boolean;
}

export type ColumnType =
  | "String"
  | "Int"
  | "Float"
  | "Decimal"
  | "Boolean"
  | "DateTime"
  | "Json"
  | "Enum";

export interface DbColumn {
  name: string;
  type: ColumnType;
  enum?: string | null;
  required: boolean;
  unique: boolean;
  primary: boolean;
  references: { table: string; column: string } | null;
  description: string;
  example: string;
  source: string | null;
}

export interface DbTable {
  name: string;
  label: string;
  description: string;
  columns: DbColumn[];
}

export interface DatabaseSchema {
  status: "draft" | "ready";
  /** "none": a simple site without a database (content in files, forms by email). */
  mode?: "database" | "none";
  content_files?: { file: string; holds: string }[];
  email_forms?: { form: string; to: string; note: string }[];
  /** Without a database: what the plan loses. */
  left_out?: string[];
  tables: DbTable[];
  relations: {
    from_table: string;
    to_table: string;
    type: "one-to-one" | "one-to-many" | "many-to-many";
    label: string;
  }[];
  enums: { name: string; values: string[] }[];
  data_sources: {
    file: string;
    sheet: string;
    maps_to: string | null;
    rows: number | null;
    notes: string;
  }[];
  data_issues: {
    severity: "info" | "warning";
    message: string;
    source: string;
  }[];
  assumptions: string[];
  open_questions: string[];
}

export interface ColumnProfile {
  name: string;
  inferred_type: string;
  filled_percent: number;
  unique_count: number;
  samples: string[];
  personal: boolean;
}

/** The owner's existing database, connected read-only as a source for the design. */
export interface SourceDb {
  provider: DbProvider;
  label: string;
  host: string;
  database: string;
  table_count: number;
  connected_at: string;
}

export interface FileProfile {
  file: string;
  /** "database": the owner's existing database (connected, read-only). */
  kind: "spreadsheet" | "sql" | "database";
  sheets: {
    name: string;
    rows: number;
    columns: ColumnProfile[];
    notes: string[];
  }[];
  sql_excerpt: string | null;
  error: string | null;
}

export interface DatabaseArtifact {
  exists: boolean;
  data: DatabaseSchema | null;
  markdown: string | null;
  prisma: string | null;
  profile: FileProfile[];
  errors: string[];
  ready: boolean;
  /** Complete and valid: the owner may approve it without waiting for "ready". */
  approvable?: boolean;
}

export type DbProvider = "supabase" | "neon" | "postgres";

/** The owner's database, minus the connection string (the API never returns it). */
export interface DbConnection {
  provider: DbProvider;
  host: string;
  database: string;
  username: string;
  server_version: string;
  table_count: number;
  tested_at: string;
}

export interface ConnectionTest {
  ok: boolean;
  error: string | null;
  hint: string | null;
  host: string | null;
  database: string | null;
  username: string | null;
  server_version: string | null;
  can_create: boolean | null;
  table_count: number | null;
}

export type PhotoTag = "hero" | "menu" | "about" | "gallery" | "other";

export interface DesignKit {
  logo: string | null;
  colors: string[];
  photos: { file: string; tag: PhotoTag }[];
  references: string[];
  style_notes: string;
  avoid: string;
  mockup_format: "html" | "nextjs";
  /** The owner's 3D model (brand/model.glb), if uploaded. */
  model?: string | null;
  /** Show the model as a 3D showcase on the home page. */
  showcase_3d?: boolean;
  /** Who draws the style options: Stackee's own designer, or Google Stitch as well. */
  design_engine?: DesignEngine;
}

export type DesignEngine = "gagesite" | "stitch";

/** Google Stitch, connected once for this Stackee (the key itself is never sent back). */
export interface StitchStatus {
  connected: boolean;
  hint: string | null;
  tools: string[];
  connected_at: string | null;
}

export type DesignFileKind = "logo" | "photo" | "reference" | "model";

export interface DesignPalette {
  background: string;
  surface: string;
  text: string;
  muted: string;
  primary: string;
  primary_text: string;
  accent: string;
  border: string;
}

export interface DesignArtifact {
  exists: boolean;
  status: "choosing" | "designing" | "ready" | null;
  /** A design plan exists (it comes before the styles), so the design has started. */
  has_plan?: boolean;
  chosen_direction: number | null;
  open_questions: string[];
  directions: {
    id: number;
    name: string;
    summary: string;
    /** The style Stackee would pick, when it offers several. */
    recommended?: boolean;
    /** Who drew it: "stitch" when Google Stitch did. */
    made_with?: DesignEngine;
    /** Google Stitch's own screen for this style, as Stitch drew it (file names). */
    stitch_original?: { image?: string; html?: string } | null;
    /** The real products whose layout and flow this style follows (from Stackee's research). */
    inspired_by?: string[];
    /** One sentence: which patterns come from them. */
    borrowed?: string;
    palette: DesignPalette;
    fonts: { display: string; body: string };
    radius: string;
    file: string;
    exists: boolean;
  }[];
  tokens: {
    palette: DesignPalette;
    fonts: { display: string; body: string };
    radius: string;
    style_notes?: string;
  } | null;
  components: DesignComponent[];
  /** "components.html" once the library exists. */
  components_file: string | null;
  /** The key pages drawn in this step. */
  pages: {
    slug: string;
    name: string;
    path: string;
    file: string;
    exists: boolean;
  }[];
  /** Pages built straight in Stage 4 from the component library. */
  later_pages?: { name: string; path: string }[];
  /** Bumps only when a preview file changes. */
  version?: number;
  markdown: string | null;
  errors: string[];
  ready: boolean;
  /** The owner skipped UI Design to build a landing page (Stage 4 designs it). */
  skipped?: boolean;
}

export interface DesignComponent {
  id: string;
  name: string;
  group:
    | "Foundations"
    | "Buttons"
    | "Forms"
    | "Navigation"
    | "Cards"
    | "Sections"
    | "Feedback"
    | string;
  description: string;
  used_on: string[];
}

/** Events streamed from a `claude -p` run (see backend/app/runner.py). */
export type RunEvent =
  | { type: "queued"; reason?: "account"; account?: string }
  | { type: "started" | "message_start" }
  | { type: "init"; session_id: string; model: string }
  | { type: "text_delta"; text: string }
  | { type: "tool_use"; name: string; summary: string; id?: string; view?: WorkView }
  /** What a tool gave back (a command's output, a file's text), for the live view of the work. */
  | { type: "tool_result"; id: string; text: string; is_error: boolean }
  | {
      type: "result";
      is_error: boolean;
      cost_usd: number | null;
      duration_ms: number;
      num_turns: number;
    }
  | { type: "artifact"; ready: boolean; errors: string[] }
  | { type: "done"; status: "succeeded" | "failed" }
  /** The owner's messages that waited went to the bot as this new run, right after this one. */
  | { type: "next"; run_id: string };

/**
 * What a bot is looking at in one step, for the live view of its work. Files that may hold keys come
 * as `hidden` (named, never shown); anything that looks like a token is already masked.
 */
export type WorkView =
  | { kind: "terminal"; command: string }
  | { kind: "code"; path: string; op: "read" | "write" | "edit"; text?: string; edits?: { old: string; new: string }[]; hidden?: boolean }
  | { kind: "file"; path: string; media: "image" | "pdf" }
  | { kind: "files"; paths: string[]; more: number }
  | { kind: "browser" };

/** A key or setting the website reads. The value never comes back: only whether it is set and a hint. */
export interface ProjectKey {
  name: string;
  purpose: string;
  secret: boolean;
  required: boolean;
  /** owner: defined by the owner (any name); online: the finished code needs it to go live (Stage 5). */
  source: "owner" | "online";
  set: boolean;
  /** Last 4 characters of a secret (the whole value of a non-secret setting). */
  hint: string;
}

export interface ProjectKeys {
  keys: ProjectKey[];
  /** Keys the plan proposed that the owner hasn't added: one click to add, or ignore. */
  suggestions: { name: string; purpose: string; secret: boolean }[];
}

/** The Claude accounts Stackee can run on. Tokens never leave the server; only the last 4 characters. */
export interface ClaudeAccount {
  id: string;
  name: string;
  hint: string;
  active: boolean;
  /** "token": a Claude subscription (claude setup-token). "api_key": an Anthropic Console key, paid per use. */
  kind: "token" | "api_key";
  created_at: string | null;
  last_used_at: string | null;
}
export interface ClaudeAccounts {
  /** null: runs use this computer's own Claude Code login. */
  active_id: string | null;
  /** `installed`: Claude Code is on this computer (older servers leave it out). */
  computer: { installed?: boolean; logged_in: boolean; email: string | null; plan: string | null };
  accounts: ClaudeAccount[];
  /** Stackee can run the claude.ai sign-in itself, no terminal needed (not on Windows). */
  signin?: boolean;
  /** A friend's online Stackee on the hub: there is no "this computer" login. */
  hosted?: boolean;
}

/**
 * OpenAI accounts bots run on through the Codex CLI, all added without a browser here: an API key
 * (kept encrypted on the server), or a ChatGPT subscription signed in with a device code.
 * A bot's account id for one is "openai:<id>"; "openai:codex" is this computer's own Codex login.
 */
export interface OpenAIAccount {
  id: string;
  name: string;
  hint: string;
  kind: "api_key" | "chatgpt";
  /** ChatGPT accounts: whether its sign-in still holds. */
  logged_in?: boolean;
  created_at: string | null;
  last_used_at: string | null;
}
/** A ChatGPT sign-in in progress: open `url` on any device and type `code`. */
export interface OpenAILogin {
  id: string;
  name: string;
  status: "starting" | "waiting" | "done" | "failed" | "cancelled";
  url: string | null;
  code: string | null;
  error: string | null;
  account_id: string | null;
}
/** A skill in the owner's library: every bot can use it unless its settings turn it off. */
export interface LibrarySkill {
  id: string;
  name: string;
  description: string;
  /** The whole SKILL.md. */
  body: string;
  enabled: boolean;
  /** "you": added by the owner; "playbook": saved from a suggestion. */
  source: "you" | "playbook";
  updated_at: string;
}

/** A procedure Stackee saw the bots repeat, drafted as a skill for the owner to save or dismiss. */
export interface PlaybookSuggestion {
  id: string;
  name: string;
  description: string;
  body: string;
  why: string;
  created_at: string;
}

export interface SkillLibrary {
  skills: LibrarySkill[];
  suggestions: PlaybookSuggestion[];
  /** Looking at recent runs for playbooks by itself (about once a day). */
  watch: { on: boolean; last_checked: string | null; error: string | null; checking: boolean };
}

/** A service set up once on the Connections page (an MCP server). Bots get it when it's attached in their settings. */
/** A bot's work on a schedule (Settings, Automations): the instruction reaches the bot through its
 * project's lead chat at each time. */
export type AutomationRepeat = "hours" | "daily" | "weekdays" | "weekly" | "monthly" | "once" | "when";
/** What starts a "when" automation: a new Gmail email, a Calendar event, a message to the owner's Telegram bot. */
export interface AutomationTrigger {
  source: "gmail" | "calendar" | "telegram";
  /** gmail, calendar: the accounts (connector ids) it watches. */
  connectors?: string[];
  /** gmail: a Gmail search; calendar: words in the title; telegram: words, comma-separated (empty: any). */
  match: string;
  event?: "new" | "before";
  minutes?: number;
}
export interface AutomationRun {
  at: string;
  status: "sent" | "skipped" | "missed" | "failed";
  note: string;
  /** How a run that reached the bot ended (from the task the lead made for it), when known. */
  result?: { state: "working" | "waiting" | "done" | "failed" | "stopped"; note: string };
}
export interface AutomationDetails {
  project_id: string;
  bot: string;
  name: string;
  instruction: string;
  repeat: AutomationRepeat;
  at_time: string;
  days: number[];
  every_hours: number;
  month_day: number;
  on_date: string;
  tz: string;
  enabled: boolean;
  trigger?: AutomationTrigger | null;
}
export interface Automation extends AutomationDetails {
  /** "when": what starts it, in words. */
  trigger_text?: string;
  /** "when": why its last check couldn't be done (an account to sign in to again). */
  trigger_problem?: string;
  id: string;
  project: string | null;
  solo: boolean;
  bot_name: string | null;
  next_at: string | null;
  history: AutomationRun[];
  updated_at: string;
}
export interface AutomationTarget {
  project_id: string;
  project: string;
  solo: boolean;
  bots: { key: string; name: string }[];
}
export interface Automations {
  automations: Automation[];
  targets: AutomationTarget[];
}

/** A tool a connector's service offers bots, as its MCP server describes it. */
export interface ConnectorTool {
  name: string;
  title: string;
  description: string;
  params: { name: string; type: string; description: string; required: boolean }[];
  read_only: boolean;
  destructive: boolean;
}

/** Whether a connector's service answered, who it said it is, and its tools. */
export interface ConnectorCheck {
  ok: boolean;
  error: string | null;
  server: { name: string; version: string; protocol: string; instructions: string } | null;
  tools: ConnectorTool[];
  /** When it was checked (seconds since 1970), and how long it took. */
  checked_at: number;
  took_ms: number;
}

/** KakaoTalk's Manage window: the friend invite link, who can get messages, and the address to register. */
export interface KakaoFriends {
  invite: string;
  friends: string[];
  problem: string;
  redirect: string;
}
export interface Connector {
  id: string;
  name: string;
  /** A well-known service's logo. */
  brand: string | null;
  transport: "http" | "sse" | "stdio";
  url: string;
  command: string;
  /** The key names its tokens travel in. */
  keys: string[];
  /** The keys whose value is set (values never come back from the server). */
  set: string[];
  /** The bots it's attached to. */
  used_by: { project_id: string; project: string; bot: string; bot_name: string }[];
  /** A remote service that signs in (OAuth) instead of taking a token. */
  signin?: boolean;
  /** The owner has signed in to it (the token itself never comes back). */
  signed_in?: boolean;
  /** When the owner signed in. */
  since?: string | null;
  /** The account it signed in as (Google services), e.g. you@gmail.com. */
  account?: string;
  /** Turns callers away and has no sign-in Stackee can use (GitHub): it takes a pasted token. */
  token_only?: boolean;
  /** What went wrong the last time Stackee checked it (empty when it worked or wasn't checked since it changed). */
  problem?: string;
  updated_at: string;
}

/** The owner's own Google app, which Google's services sign in with. Its secret never comes back. */
export interface GoogleApp {
  /** The owner added their own Google app. */
  set: boolean;
  /** Stackee's own Google app is set up: Sign in with Google needs nothing from the owner. */
  builtin: boolean;
  /** A Google sign-in can start (their own app, or Stackee's). */
  ready: boolean;
  client_id: string;
  /** The address to add under "Authorized redirect URIs" in Google Cloud. */
  redirect: string;
}

export interface ConnectorDetails {
  name: string;
  brand?: string | null;
  transport: Connector["transport"];
  url?: string;
  command?: string;
  keys?: string[];
}

export interface OpenAIAccounts {
  computer: { installed: boolean; logged_in: boolean; detail: string | null };
  accounts: OpenAIAccount[];
  logins: OpenAILogin[];
}
export const OPENAI_COMPUTER = "openai:codex";

/** What the bots may do from the chat, per project: change files or only read, and folders outside the project they may read. */
/** A bot made in a project, as Bots lists it to run on its own. */
export interface ProjectBot {
  id: string;
  name: string;
  does: string;
  color: string;
  icon: string;
  notes: string;
  tools: Record<string, boolean>;
  skills: { name: string; description: string; body: string; enabled: boolean }[];
  project_id: string;
  project: string;
}

export interface ChatAccess {
  mode: "edit" | "read";
  folders: string[];
}

/** An OpenAI model a bot on an OpenAI account can run on, as Codex lists them (best first). */
export interface OpenAIModel {
  id: string;
  name: string;
  note: string;
}

/** How the lead runs the team: follow the wiring, decide itself, or route messages and follow the wiring. */
export type LeadMode = "sequence" | "lead" | "both";

/** One note in a project's shared memory (backend memory.py). */
export type MemoryKind = "decision" | "fact" | "preference";
export interface MemoryNote {
  id: number;
  kind: MemoryKind;
  text: string;
  source: string;
  updated_at: string;
}

/** One bot as the owner wired it, sent to the server so the lead can run the team. */
export interface TeamBotConfig {
  key: string;
  name: string;
  does: string;
  wave: number;
  connected: boolean;
  /** The bots wired into this one on the canvas: it starts after them. */
  needs?: string[];
  approval: "ask" | "auto";
  notes: string;
  /** Built-in skills turned off, and the owner's own skills (switched on). */
  skills_off?: string[];
  skills?: { name: string; body: string }[];
}

/** The lead: its chat (owner, lead, and what passed between the lead and the bots) and what it's doing. */
/** One project's lead chat, for the sidebar: its last line, and whether the lead needs you. */
export interface LeadChatSummary {
  id: string;
  name: string;
  created_at: string;
  last: { text: string; role: string; kind: string | null; bot: string | null; bot_name: string | null; at: string } | null;
  needs_you: boolean;
  busy: boolean;
}

/** A bot run on its own (its own chat, outside any project), as the chat list's Bots section shows it. */
export interface SoloChatSummary {
  bot_id: string;
  project_id: string;
  created_at: string;
  name: string;
  does: string;
  color: string;
  icon: string;
  character: string | null;
  last: { text: string; role: string; at: string } | null;
  busy: boolean;
  needs_you: boolean;
}

export interface LeadInfo {
  config: { mode: LeadMode; bots: TeamBotConfig[] };
  state: {
    status: "idle" | "thinking" | "working" | "waiting_owner";
    bot: string | null;
    question: string | null;
    detail: string | null;
    /** Held for approval because the bot's changes go to GitHub when approved. */
    push?: boolean;
  };
  busy: boolean;
  /** The Tasks board: the owner's requests broken into tasks, one bot each. */
  tasks?: LeadTask[];
  /** Every bot waiting on the owner, in the team's order: its questions, or its work to review. */
  asks?: OwnerAsk[];
  messages?: Message[];
}

/** What one bot waits on the owner for (lead.py asks). */
export interface OwnerAsk {
  bot: string;
  task: number;
  title: string;
  /** Its work is finished and waits for the owner's OK (no questions). */
  review: boolean;
  /** The questions only the owner can answer, each with the common answers to tap. */
  questions: { text: string; options: string[]; more: string }[];
  /** What the lead settled itself instead of asking. */
  settled: string[];
}

export interface LeadTask {
  id: number;
  request: string;
  title: string;
  detail: string;
  /** The bot's stage key. */
  bot: string;
  /** "waiting": needs the owner (an answer or a review). */
  status: "todo" | "doing" | "waiting" | "done" | "failed";
  note: string | null;
  position: number;
  created_at: string;
  started_at: string | null;
  finished_at: string | null;
}

/** Which Claude account each bot runs on: bot key -> account id, or "computer". Missing: the active account. */
export interface BotAccounts {
  /** Each bot's own account (bot key or "lead" -> account id); a bot with none follows the lead. */
  accounts: Record<string, string>;
  /** Accounts at their usage limit right now: account id -> when it resets ("" when unknown). */
  limited?: Record<string, string>;
}

/** One of the Chief's cards: an action waiting for the owner's OK, a link, or quick replies. */
/** What a browser did while answering: the page it ended on, its steps, and a picture after each
 * (shots/<name>-<n>.jpg). Older answers kept only the page. */
export interface BrowserTrail {
  url: string;
  title: string;
  steps?: { at?: string; text: string }[];
  frames?: { n: number; step: string; url: string; title: string }[];
}

export type ChiefCard =
  | { type: "options"; items: string[] }
  /** The page the Chief's own browser ended on while it answered (shots/<shot>.jpg). */
  | ({ type: "page"; shot: string } & BrowserTrail)
  | {
      type: "create_project" | "rename_project" | "remove_project" | "add_team" | "tell_lead" | "switch_account" | "open_project";
      status: "waiting" | "done" | "dismissed" | "failed" | "link";
      label: string;
      project?: string;
      project_name?: string;
      name?: string;
      team?: string | null;
      /** The ready-made team's name (create_project, add_team). */
      team_name?: string | null;
      message?: string;
      to?: string;
      /** The account's name (switch_account). */
      to_name?: string;
      note?: string;
      result?: string;
      /** It goes without the owner's OK (tell_lead): no buttons. */
      auto?: boolean;
      /** A sent tell_lead: the owner's message in the lead's chat that the lead's work on it starts from. */
      thread?: number;
    }
  | HandoverCard
  | AskBotCard
  | AutomationCard
  | EmailCard
  | BotReplyCard
  | BriefCard
  | TeamUpdateCard
  | ResultCard
  | ConnectChromeCard;

/** Live options the Chief found (trains, rooms, products), as a card to scan: one row each, best first. */
export interface ResultCard {
  type: "result";
  title: string;
  /** The count and what matters ("8 trains with open seats · nothing booked"). */
  subtitle: string;
  rows: { text: string; note: string; url: string }[];
  /** One line that holds for all of them (fares, what's sold out). */
  note: string;
  sources: { label: string; url: string }[];
}

/** Every site turned the Chief's own browser away and the owner's Chrome isn't connected: a button to set it
 *  up, then to ask again there (ask: the owner's request). */
export interface ConnectChromeCard {
  type: "connect_chrome";
  ask: string;
}

/** A request the Chief passed to a team's lead, and the lead's work on it so far (lead.work_since). */
export interface LeadWork {
  project: string;
  project_name: string;
  status: "idle" | "thinking" | "working" | "waiting_owner";
  finished: boolean;
  /** The lead or a bot waits on the owner. */
  waiting: boolean;
  /** Bots' finished work waiting for the owner's review in this team: approved right from the card. */
  reviews?: { bot: string; bot_name: string; title: string; done?: string }[];
  /** The bots at work in the team now, by name (an older task can carry the request on). */
  working?: string[];
  /** Bots' questions only the owner can answer, with answers to tap: answered from the card. */
  questions?: { bot: string; bot_name: string; text: string; options: string[] }[];
  tasks: { id: number; title: string; bot: string; bot_name: string; status: "todo" | "doing" | "waiting" | "done" | "failed" }[];
  /** The Chief's request first, then the lead's notes, its tasks to bots, their reports and its answer. */
  lines: {
    id: number;
    /** owner: the owner's answer to the lead (a question's answer, "Carry on"). */
    who: "chief" | "lead" | "bot" | "owner";
    kind: string;
    bot?: string | null;
    bot_name?: string | null;
    brief?: string | null;
    text: string;
    at: string;
  }[];
}

/** One thing a team did (owner_inbox.progress): a task a bot finished or stopped on, the lead's answer to the
 *  owner, or the website going live. */
export interface TeamUpdateItem {
  id: string;
  kind: "done" | "failed" | "answer" | "live" | "erp";
  /** An entry a bot made in the team's ERP (erp): its request, read live for its state now. */
  request_id?: number;
  bot: string | null;
  bot_name: string;
  /** The task's title (done, failed). */
  title: string;
  /** In brief: the bot's own summary, the answer's first sentences, or the live address. */
  text: string;
  /** The whole report or answer, when it says more than the brief. */
  full: string;
  at: string;
}

/** A team's progress, posted into the Chief's chat as it happens: one card per project, so an owner running
 *  several projects from the Chief sees which team each result came from. */
export interface TeamUpdateCard {
  type: "team_update";
  project: string;
  project_name: string;
  items: TeamUpdateItem[];
}

/** One thing in the Chief's brief: waiting on the owner (question, review, lead, browser), finished
 *  (done, live) or broken (failed), in one project. */
export interface BriefItem {
  id: string;
  kind: "question" | "review" | "lead" | "browser" | "server" | "erp" | "send" | "done" | "live" | "failed" | "stalled" | "slow" | "down";
  project: string;
  project_name: string;
  bot?: string | null;
  bot_name?: string;
  /** The question, the work's title, the browser's request, the tasks finished, or the live address. */
  text: string;
  /** Questions after the first one (question). */
  more?: number;
  /** Tasks finished (done). */
  count?: number;
  /** Why it stopped (failed). */
  note?: string;
  /** What a browser waits for: take_over or approve. */
  ask?: string;
  /** How long, in words (a check-in's stalled, slow and reminded items; the phone's text). */
  since?: string;
  /** The same, in minutes, for the app to word in the owner's language. */
  minutes?: number | null;
  /** The work was paused by a restart and waits for "carry on" (stalled). */
  paused?: boolean;
  /** The first question's answers to tap (question). */
  options?: string[];
  /** A command for the owner's server (server): its id to answer, and why the bot wants it. */
  command_id?: number;
  why?: string;
  /** A draft in the project's ERP waiting for the owner's OK (erp): its request id, and where it opens in ERPNext. */
  request_id?: number;
  link?: string;
}

/** What reached the owner without them asking: "now" (can't wait), the "daily" brief, or a "checkin"
 *  (backend checkin.py: what went wrong quietly, and the Chief's words on the owner's checklist). */
export interface BriefCard {
  type: "brief";
  mode: "now" | "daily" | "checkin";
  items: BriefItem[];
  /** Items left out of the card. */
  more?: number;
  /** The Chief's own words (a check-in with the owner's checklist). */
  text?: string;
  /** A check-in the owner asked for that found nothing. */
  quiet?: boolean;
}

/** One rule about what bots may do. "code": Stackee itself enforces it; "instructions": the bots are told
 *  and their work is checked, but a bot could still get it wrong. */
export interface OwnerRule {
  text: string;
  detail: string;
  enforced: "code" | "instructions";
}

export interface OwnerRules {
  own: OwnerRule[];
  ask: OwnerRule[];
  never: OwnerRule[];
}

/** The owner's phone (backend gateway.py): their Telegram chat, paired once, and what reaches it. */
/** One of the owner's servers, for their Server bot (backend server_bot.py). */
/** A saved sign-in (backend vault.py): only its name and site ever come back, never the values. */
/** The Stackee Chief extension in the owner's own Chrome (Settings, Your Chrome). */
export interface OwnerChrome {
  paired: boolean;
  connected: boolean;
  version: string | null;
  /** An older copy of the extension runs there: it needs a reload in Chrome first. */
  outdated: boolean;
  since: number | null;
  /** Where the extension's files are, for Chrome's Load unpacked. */
  extension_folder: string;
  steps: { at: number; text: string }[];
}

export interface SavedLogin {
  id: string;
  name: string;
  site: string;
  created_at: number;
  last_used: number | null;
}

export interface OwnerServer {
  id: string;
  name: string;
  host: string;
  port: number;
  user: string;
  /** Stackee's own key for it: the owner adds it to the account's ~/.ssh/authorized_keys. */
  public_key: string;
  /** Stackee has signed in to it at least once. */
  connected: boolean;
  /** A starting sudo list (/etc/sudoers.d) for the owner to edit and install themselves. */
  sudoers: string;
  created_at: string;
}

/** A command a bot asked to run on one of the owner's servers. Nothing runs until the owner allows it. */
/** A message a bot wants to send for the owner (backend send_gate.py): it goes out only after their OK. */
export interface SendRequest {
  id: number;
  project_id: string;
  /** The team's name ("" for the Chief and a bot on its own). */
  project: string;
  bot: string;
  bot_name: string;
  /** The connected service it goes out with, as the owner named it. */
  service: string;
  /** Everything in the message. `known`: a label Stackee has words for (To, Subject...). */
  fields: { label: string; text: string; known: boolean }[];
  why: string;
  headline: string;
  /** unsure: it may have gone out, so it's never repeated by itself. */
  status: "asking" | "sending" | "sent" | "failed" | "declined" | "unsure";
  result: string;
  /** It certainly never left: it may be approved again. */
  can_retry: boolean;
  asked_at: string;
  answered_at: string | null;
}

export interface ServerCommand {
  id: number;
  server_id: string;
  server: string;
  project_id: string;
  bot: string;
  command: string;
  why: string;
  /** read: only looks; change: changes something; sudo: sudo or Docker (full control). */
  risk: "read" | "change" | "sudo";
  status: "asking" | "running" | "done" | "failed" | "denied" | "expired" | "refused" | "stopped";
  exit_code: number | null;
  output: string;
  answered_via: string;
  asked_at: string;
  answered_at: string | null;
  finished_at: string | null;
}

/** A draft entry a bot made in the project's ERP and asks the owner to make final (backend erp.py). */
export interface ErpRequest {
  id: number;
  project_id: string;
  bot: string;
  doctype: string;
  docname: string;
  /** What the draft says, read from it (plain text). */
  summary: string;
  /** The bot's own sentence on why. */
  why: string;
  party: string;
  amount: number | null;
  currency: string;
  status: "asking" | "submitting" | "done" | "failed" | "declined" | "gone";
  /** What happened, in plain words, once answered. */
  result: string;
  /** The draft in ERPNext. */
  link: string;
  asked_at: string | null;
  answered_at: string | null;
}

/** A project's ERP (ERPNext): none yet, or one Stackee runs on this PC ("local") or the owner's own ("own"). */
export type ErpStatus =
  | { exists: false; can_run_here: boolean }
  | {
      exists: true;
      kind: "local" | "own";
      url: string;
      status: "starting" | "stopping" | "ready" | "failed" | "stopped";
      /** What it's doing while it starts. */
      step: string;
      error: string;
      company: string;
      country: string;
      currency: string;
      /** "Administrator" for one Stackee runs, "" for the owner's own. */
      login_user: string;
      can_run_here: boolean;
      /** Drafts waiting for the owner's OK. */
      waiting: ErpRequest[];
    };

export interface PhoneSettings {
  /** The bot in use has what it needs: the Telegram connector's token, or (via "hub") this PC on a hub. */
  connected: boolean;
  /** "own": the owner's own bot. "hub": the bot their Stackee account shares with everyone. */
  via: "own" | "hub";
  /** This PC is connected to a Stackee account (Settings, Use from anywhere), so its shared bot can be used. */
  hub_ready: boolean;
  paired: boolean;
  chat_name: string;
  /** The bot's username, for its t.me link (known after a pairing code was made). */
  bot: string;
  /** A pairing code still valid, or null. */
  code: string | null;
  problem: string;
  /** Alerts held for quiet hours or the limit, sent together later. */
  held: number;
  on: boolean;
  urgent: boolean;
  daily: boolean;
  finished: boolean;
  every_task: boolean;
  quiet_from: string;
  quiet_to: string;
  per_hour: number;
  events: { id: number; status: "new" | "routed" | "paired" | "ignored"; text: string; from: string; at: string }[];
}

/** When the Chief tells the owner things: the daily brief (on, at HH:MM in tz) and what can't wait (now). */
/** The Chief's check-in now and then (backend checkin.py). */
export interface CheckinSettings {
  on: boolean;
  /** Minutes between check-ins: 30, 60, 120 or 240. */
  every: number;
  /** The owner's hours, HH:MM in the brief's time zone. */
  start: string;
  end: string;
  /** The owner's own checklist: when set, each check-in also asks the AI about it. */
  notes: string;
  last_at: string;
}

export interface BriefSettings {
  on: boolean;
  now: boolean;
  at: string;
  /** IANA time zone; "" = this computer's. */
  tz: string;
  /** Each team's results, posted into the Chief's chat as they happen. */
  feed: boolean;
}

/** A task for one of the owner's own bots (each works on its own, outside any project), or (ask_lead) a
 *  question for a team's lead, which the Chief asks without the owner's OK: the same conversation card. */
/** An automation the Chief offers (backend chief_automations.py): a bot does a job on a schedule, with
 * the owner's connected services it needs. Set up when the owner presses OK. */
export interface AutomationCard {
  type: "automation";
  status: "waiting" | "done" | "dismissed" | "failed";
  label: string;
  name: string;
  /** One of the owner's own bots, or "new" (made for this job on OK). */
  bot: string;
  /** The job reads websites: the bot gets web access on OK. */
  web?: boolean;
  bot_name: string;
  does: string;
  color?: string;
  character?: string;
  /** The bot's own workspace; null for a saved bot that hasn't run yet (the page opens it first). */
  project?: string | null;
  instruction: string;
  /** In words, like "every day at 09:00 (Asia/Seoul)". */
  when: string;
  services: { id: string; name: string; state: string }[];
  /** Why it couldn't be set up yet (a service to sign in to): it stays waiting. */
  problem?: string;
  result?: string;
  automation?: string;
}

/** What the owner changed on an email card before Save. */
export interface EmailEdits {
  to: string;
  cc: string;
  subject: string;
  body: string;
  account: string;
}
/** An email the Chief drafted (backend chief_email.py): the owner edits it and saves it to Drafts. */
export interface EmailCard extends EmailEdits {
  type: "email";
  status: "waiting" | "done" | "dismissed" | "failed";
  label: string;
  /** Mailboxes it can be saved to: signed-in Gmail, or Stackee's Email service. */
  accounts: { id: string; name: string; ready: boolean }[];
  problem?: string;
  result?: string;
}

export interface AskBotCard {
  type: "ask_bot" | "ask_lead";
  /** ask_lead: the team's name. */
  project_name?: string;
  /** ask_bot: a question only, sent without the owner's OK (no buttons). */
  auto?: boolean;
  status: "waiting" | "done" | "dismissed" | "failed";
  label: string;
  /** The bot's id (a saved bot's, or one made in a project), as /v2/bot/<id> opens it. */
  bot: string;
  bot_name: string;
  does: string;
  color?: string;
  character?: string;
  /** Its own workspace; null for a saved bot that hasn't run yet (the page opens it first). */
  project?: string | null;
  task: string;
  /** ask_bot: skills the Chief found for this job that the bot doesn't have: read on the card, kept by the bot on yes. */
  skills?: { name: string; description: string; body: string; source: string }[];
  /** Skill links that couldn't be used, with why. */
  skill_problems?: string[];
  /** After the button: it's working, it answered (the Chief is telling the owner), or the Chief told them. */
  asked?: "working" | "answered" | "told";
  /** The Chief and the bot's conversation in order (the task first); older cards have only task and answer. */
  /** shot: the page the bot's browser ended on, for a turn where it used its browser. */
  turns?: { who: "chief" | "bot"; text: string; failed?: boolean; shot?: { run: string } & BrowserTrail }[];
  /** The bot's run, while it works (its live steps). */
  run?: string;
  /** The bot's answer (or why it stopped), shown in the card under the task. */
  answer?: string;
  failed?: boolean;
  /** Its work waits for the owner's OK in its workspace. */
  waiting?: boolean;
  result?: string;
}

/** Marks a message as a bot's answer to what the owner asked it through the Chief. */
export interface BotReplyCard {
  type: "bot_reply";
  bot: string;
  bot_name: string;
  color?: string;
  character?: string;
  project?: string | null;
  failed?: boolean;
  /** Its work waits for the owner's OK in its workspace. */
  waiting?: boolean;
}

/** One bot of the team the Chief designed for a handover: from the catalogue (its id), or new. */
export interface HandoverBot {
  /** "ready:<team>:<id>", "saved:<id>", or "new" for a bot the project makes. */
  id: string;
  name: string;
  does: string;
  /** Its job on this project, in the Chief's words. */
  job: string;
  new?: boolean;
  color?: string;
  character?: string;
  /** A new bot's instructions for this project, from the Chief. */
  instructions?: string;
  /** Skills the Chief found on GitHub for a new bot: shown on the card, given to the bot on yes. */
  skills?: { name: string; description: string; body: string; source: string }[];
  /** Skill links that couldn't be used, with why. */
  skill_problems?: string[];
  /** The earlier bots on the card it waits for, by name ([]: starts right away). Missing: the one before it. */
  after?: string[];
}

/** The Chief's handover: a new project's brief, and the team that takes it (designed or ready-made). */
export interface HandoverCard {
  type: "handover";
  status: "waiting" | "done" | "dismissed" | "failed";
  label: string;
  name: string;
  brief: string;
  bots: HandoverBot[];
  /** The owner left the decisions to the lead: the team's bots approve their work automatically. */
  auto?: boolean;
  /** The ready-made team that fits best, if one does. */
  team?: string;
  team_name?: string;
  team_bots?: string[];
  /** The team picked (the Chief's suggestion until the owner presses the button). */
  choice: "designed" | "ready";
  project?: string;
  project_name?: string;
  /** The owner's files that go with the brief (in the Chief's folder), and their copies in the new project. */
  files?: ChatFile[];
  project_files?: ChatFile[];
  /** After the button: the brief went to the lead, waits for the project's screen, or got stuck. */
  handover?: "sent" | "pending" | "stuck";
  result?: string;
  /** Sent: the brief in the new team's lead chat, which the team's work on it starts from (followed live). */
  thread?: number;
}

export interface ChiefMessage {
  id: number;
  /** "bot": one of the owner's bots answering what they asked it through the Chief. "update": posted without
   *  anyone writing (the brief, a team's progress). */
  role: "user" | "chief" | "bot" | "update";
  content: string;
  cards: ChiefCard[];
  /** Files the owner attached (in the Chief's own folder: api.chiefFileUrl). */
  files?: ChatFile[];
  /** Where the owner wrote it when not this chat ("telegram": their phone). */
  via?: string;
  created_at: string;
}

export interface ChiefChat {
  messages: ChiefMessage[];
  /** The Chief is answering. */
  busy: boolean;
  /** A bot the owner asked through the Chief is still working. */
  asking?: boolean;
  /** The name the owner gave it ("Chief" by default). */
  name?: string;
  /** The owner's messages waiting for the answer in progress to finish: answered together right after. */
  queued?: number[];
  /** What it's doing now, for its face: on a web page, waiting for the owner, thinking, a bot it asked at work. */
  doing?: "browsing" | "needs_you" | "thinking" | "helping" | "";
}

/** The Chief's models (Claude's aliases) and how hard it thinks. */
/** One line of the sidebar's Activity (backend hub.py), latest first. */
export interface ActivityItem {
  kind: "task_done" | "task_failed" | "routine" | "routine_failed" | "run_failed" | "made_file" | "update";
  title: string;
  detail: string;
  status?: string;
  /** "team": a team's project. "assistant": the Chief itself (no project_id), or one of the owner's own bots. */
  side: "team" | "assistant";
  project_id: string | null;
  project: string;
  /** One of the owner's own bots: its page is /v2/bot/<bot_id> (project_id is its hidden workspace). */
  bot_id?: string;
  at: string;
}

/** A file in the sidebar's Files: one the Chief keeps, or one of a team's chat files. */
export interface HubFile {
  file: string;
  name: string;
  kind: string;
  size: number;
  at: string;
  source: "chief" | "team";
  project_id: string | null;
  project: string;
  /** In one of the owner's own bots' chats: its page is /v2/bot/<bot_id>. */
  bot_id?: string;
  /** A file the owner gave the Chief that it passed on: the teams that have it too. */
  also?: { project_id: string; project: string }[];
}

/** Claude's alias, or a ChatGPT model as "openai:<model id>" ("openai:" alone: whatever Codex picks). */
export type ChiefModel = "fable" | "opus" | "sonnet" | "haiku" | `openai:${string}`;
export type ChiefEffort = "low" | "medium" | "high" | "xhigh" | "max";

/** The Chief's own settings: its name, the owner's instructions for it, and its skills. */
export interface ChiefSettings {
  name: string;
  instructions: string;
  /** The model it answers with, and its reasoning effort. */
  model?: ChiefModel;
  effort?: ChiefEffort;
  skills: { id: string; name: string; description: string; body: string; enabled: boolean }[];
  /** Library skills (ids) the Chief doesn't use. */
  library_off: string[];
  /** Its older conversation is folded into a summary. */
  compacted: boolean;
  /** Its switches: web search, its own browser, and the owner's services (connector ids) it may use. */
  tools: { web: boolean; browser: boolean; connectors: string[] };
}

/** The account a bot runs on: its own, else the lead's (the team follows the lead), "" = the default in Settings. */
export function runsOn(b: BotAccounts | null | undefined, bot: string): string {
  const own = b?.accounts[bot];
  if (own) return own;
  return bot === "lead" ? "" : (b?.accounts.lead ?? "");
}

/** A key used in one or more projects (the dashboard's Keys page). Never a value: only set or not, and a hint. */
export interface SharedKey {
  name: string;
  purpose: string;
  secret: boolean;
  projects: { id: string; name: string; set: boolean; hint: string; source: "owner" | "online" }[];
}
export interface SharedKeys {
  keys: SharedKey[];
  projects: { id: string; name: string }[];
}

/** Stage 1's workflow flowchart (docs/01-flowchart.json), made by Stackee once the requirements are in. */
export interface FlowchartNode {
  id: string;
  type: "start" | "step" | "decision" | "end";
  label: string;
  actor?: string;
  page?: string;
  flow?: string;
}
export interface Flowchart {
  version?: number;
  summary?: string;
  nodes: FlowchartNode[];
  edges: { from: string; to: string; label?: string }[];
  gaps?: { question: string; why?: string }[];
}
export interface FlowchartInfo {
  chart: Flowchart | null;
  error: string | null;
  generated_at: number | null;
  /** The plan changed after the flowchart was made. */
  stale: boolean;
  running: boolean;
  failed: boolean;
  can_generate: boolean;
  /** Why it can't be generated yet (plain words). */
  reason: string;
}

/** The server's reason in plain words: a message, or the first of a list of input problems
 *  (FastAPI's validation answer is a list of objects, never shown as "[object Object]"). */
function errorText(detail: unknown): string | undefined {
  if (typeof detail === "string") return detail;
  if (Array.isArray(detail) && detail.length) {
    const first = detail[0] as { msg?: string; loc?: unknown[] };
    const field = Array.isArray(first?.loc)
      ? first.loc.filter((p) => p !== "body").join(" ")
      : "";
    if (first?.msg) return field ? `${field}: ${first.msg}` : first.msg;
  }
  return undefined;
}

/** The backend couldn't be reached at all (stopped, restarting, or the network is down). */
export const OFFLINE_MESSAGE =
  "Can't reach Stackee right now. Check that it's running, then try again. Nothing you did was lost.";

/** Sent when Stackee's server stops answering (detail false) and when it answers again (true). */
export const CONNECTION_EVENT = "stackee:connection";
let reachable = true;
function connection(up: boolean) {
  if (up === reachable || typeof window === "undefined") return;
  reachable = up;
  window.dispatchEvent(new CustomEvent(CONNECTION_EVENT, { detail: up }));
}

/** fetch, with a plain message instead of "Failed to fetch" when the backend can't be reached. */
async function safeFetch(input: string, init?: RequestInit): Promise<Response> {
  try {
    const response = await fetch(input, init);
    connection(true);
    return response;
  } catch (e) {
    if ((e as Error)?.name === "AbortError") throw e;
    connection(false);
    throw new Error(OFFLINE_MESSAGE);
  }
}

/** Whether Stackee's server answers now (for the reconnecting notice's own retries). */
export async function checkConnection(): Promise<boolean> {
  try {
    await safeFetch(`${API_URL}/api/ping`, { cache: "no-store" });
    return true;
  } catch {
    return false;
  }
}

/** The bots' computers (backend sandbox.py): why they can't start here, if they can't, and the set-up. */
export interface SandboxBuild {
  state: "idle" | "building" | "done" | "failed";
  error: string | null;
  at: string | null;
}
export interface SandboxStatus {
  problem: string | null;
  build: SandboxBuild;
}

/** One changed file with its lines, as GitHub lists a pull request's files. */
export interface DiffFile {
  name: string;
  status: string;
  additions: number;
  deletions: number;
  patch?: string;
  too_long?: boolean;
}

/** A pull request Stackee opened and the owner merges from the team chat (backend pull_requests.py). */
export interface PullRequestView {
  id: number;
  source: "repo" | "website";
  bot: string;
  repo: string;
  number: number;
  url: string;
  base: string;
  head: string;
  title: string;
  state: "open" | "merged" | "closed";
  head_sha: string;
  mergeable: boolean | null;
  merge_state: string | null;
  files: { name: string; status: string; additions: number; deletions: number }[];
  checks: { state: "passing" | "failing" | "pending" | "none"; runs: { name: string; state: string; url?: string | null }[] };
  review: {
    sha: string;
    /** none: no PR reviewer on the team; waiting / reviewing: the reviewer bot has it. */
    state: "none" | "waiting" | "reviewing" | "done" | "failed";
    /** The reviewer bot's name. */
    name?: string;
    verdict?: "looks_good" | "concerns";
    summary?: string;
    /** What the reviewer ran and what it showed. */
    checks?: string;
    findings?: { file: string; line: number | null; severity: "blocker" | "major" | "minor"; problem: string; fix: string }[];
    stale?: boolean;
  } | null;
  reviewing: boolean;
  fixing: boolean;
  error: string | null;
  blockers: string[];
  created_at: string;
  merged_at: string | null;
  merged_sha: string | null;
}

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  // One content-type header whatever the caller passes (two differently written ones would be
  // merged into "application/json, application/json", which the server can't read as JSON).
  const headers = new Headers(init?.headers);
  if (!headers.has("content-type"))
    headers.set("content-type", "application/json");
  const response = await safeFetch(`${API_URL}${path}`, {
    ...init,
    headers,
    cache: "no-store",
  });
  if (!response.ok) {
    const body = await response.json().catch(() => ({}));
    throw new Error(
      errorText(body.detail) ??
        (response.status >= 500
          ? `Something went wrong on Stackee's side (${response.status}). Try again in a moment.`
          : `Request failed (${response.status})`),
    );
  }
  try {
    return (await response.json()) as T;
  } catch {
    throw new Error("Stackee sent back an answer this page couldn't read. Try again.");
  }
}

export interface HubLink {
  /** False when this page is open through the hub: changes are made on the PC itself. */
  here: boolean;
  paired: boolean;
  hub: string;
  connected: boolean;
  status: string;
  problem: string;
  folders: string[];
  home: string;
}

export interface LocalFolders {
  /** null: the list is the PC's allowed folders themselves. */
  path: string | null;
  parent: string | null;
  folders: { name: string; path: string }[];
  more: boolean;
}

export interface PreviewInfo {
  /** "offline" is set by the app itself when Stackee's server doesn't answer. */
  status:
    | "installing"
    | "building"
    | "starting"
    | "running"
    | "stopped"
    | "failed"
    | "offline";
  /** "dev" while Stackee builds (changes show at once); "production" once finished: the real build. */
  mode?: "dev" | "production";
  /** Where the running website answers, e.g. http://localhost:3100. */
  url: string | null;
  /** "UI + dedicated API": where the website's own API answers locally; its docs are at /docs. */
  api_url?: string | null;
  /** The website's port on this computer while it runs or starts. */
  port?: number | null;
  /** The separate API service's port, once it runs. */
  api_port?: number | null;
  /** Whether the project has a separate API service (it starts and stops with the website). */
  has_api?: boolean;
  log: string[];
}

export interface BuildPiece {
  id: string;
  /** The plan's feature id it belongs to, or "" for setup and shared work. */
  feature: string;
  title: string;
  passes: boolean;
}

export interface BuildPage {
  path: string;
  name: string;
  status: "todo" | "done";
  /** The real address to open in the preview (dynamic routes get an example id). */
  preview: string;
  /** docs/04-screens/<slug>.jpg once the platform has photographed the page. */
  screenshot: string | null;
  screenshot_at: number | null;
}

/** Stage 4 as an agent team: the task board and where the team is. */
export type TeamTaskStatus =
  | "todo"
  | "building"
  | "built"
  | "testing"
  | "passed"
  | "bug_found"
  | "fixing"
  | "blocked";
export interface TeamBug {
  id: string;
  title: string;
  severity: "blocker" | "major" | "minor" | null;
  page: string | null;
  steps: string[] | null;
  expected: string | null;
  actual: string | null;
  status: "open" | "fixed" | "cannot_reproduce" | "verified";
}
export interface TeamTask {
  id: string;
  title: string;
  kind: string;
  pages: string[];
  status: TeamTaskStatus;
  attempts: number;
  acceptance: string[];
  bugs: TeamBug[];
  /** "UI + dedicated API": which developer's lane the task is in. */
  lane?: "api" | "ui" | null;
}
export type TeamRole = "advisor" | "dev" | "api_dev" | "qa";
export interface TeamInfo {
  state: "running" | "paused" | "blocked" | "done" | "failed";
  message: string;
  current: { role?: TeamRole; task?: string; title?: string; run_id?: string };
  /** Two-lane builds: everyone at work right now, one per lane. */
  lanes?: {
    lane: "api" | "ui";
    role: TeamRole;
    task?: string;
    title?: string;
    run_id?: string;
  }[];
  tasks: TeamTask[];
  inbox: number;
  max_attempts: number;
}

/** How the website is built (Stage 4). */
export interface BuildSetup {
  setup: "all_in_one" | "api_service" | "static_external" | "landing";
  api_language: "typescript" | "python";
  /** Landing page: its showpiece (motion, a three.js scene, or a video made in Google Flow). */
  landing_style: LandingStyle;
  /** UI Design was skipped: only a landing page can be built. */
  design_skipped?: boolean;
  /** The owner chose the setup when creating the project. */
  chosen_at_start?: boolean;
  /** Stackee's recommendation for this plan, and why. */
  recommended?: BuildSetup["setup"];
  recommended_why?: string;
  /** The landing page's hero video, once uploaded or made. */
  landing_video?: { file: string; size: number } | null;
  /** The phone (9:16) version, when there is one. */
  landing_video_portrait?: { file: string; size: number } | null;
  /** Google Flow prompts the builder wrote for the hero video. */
  video_prompts?: VideoPrompt[];
  /** Static UI + another service's API: which API the pages call. */
  api_base_url: string;
  api_docs_url: string;
  api_auth: "none" | "public_key";
  api_notes: string;
  available: BuildSetup["setup"][];
  /** Static UI + another service's API, but its address is still missing. */
  needs_service: boolean;
  /** The setup has its own API, so it needs a database. */
  needs_database: boolean;
  database_ready: boolean;
  /** The owner's secret keys: they need a server, so a static UI can't use them. */
  server_keys?: string[];
  /** The build has started: changing the setup needs Start over. */
  locked: boolean;
}

/** What the owner chooses; the rest of BuildSetup is worked out by the backend. */
export type BuildSetupChoice = Pick<
  BuildSetup,
  | "setup"
  | "api_language"
  | "api_base_url"
  | "api_docs_url"
  | "api_auth"
  | "api_notes"
  | "landing_style"
>;

export type LandingStyle = "modern" | "3d" | "video";

/** What a project is: a full website (five stages) or one landing page (a brief, then the build). */
export type ProjectKind = "website" | "landing";
/** A website's build setup chosen at the start ("unsure": recommended after the plan). */
export type StartSetup =
  "unsure" | "all_in_one" | "api_service" | "static_external";

/** A landing page's short brief, in place of Plan, Database and UI Design. */
export interface LandingBriefInput {
  business_name: string;
  offer: string;
  industry?: string;
  main_action?: string;
  main_action_link?: string;
  facts?: string;
  contact?: string;
  location?: string;
  languages?: string[];
  link?: string;
  showpiece: LandingStyle;
  colors?: string[];
  style_note?: string;
  prompt?: string;
}

/** One section of a landing page's scroll storyboard. */
export interface StoryboardSection {
  id?: string;
  name: string;
  /** Where it sits in the page's scroll, 0-100. */
  scroll?: [number, number];
  content?: string;
  visual?: string;
  motion?: string;
  interaction?: string;
  phone?: string;
  reduced_motion?: string;
  uses?: string[];
}

/** The Motion Director's storyboard (docs/04-storyboard.json). */
export interface Storyboard {
  status: "draft" | "approved";
  concept: string;
  big_idea: string;
  mood?: { palette?: string[]; type?: string; light?: string; pace?: string };
  showpiece?: string;
  sections: StoryboardSection[];
  system?: Record<
    "motion" | "layout" | "components" | "interaction" | "responsive",
    unknown
  >;
  assets_needed?: string[];
  notes_for_owner?: string;
}

/** One of the looks the Motion Director offers before the storyboard (docs/04-directions.json). */
export interface Direction {
  id: string;
  name: string;
  line: string;
  big_idea: string;
  type?: { display?: string; body?: string };
  palette?: string[];
  layout?: string;
  hero?: string;
  signature_motion?: string;
  feels_like?: string;
  differs_from_others?: string;
}

export interface Directions {
  status: "choose" | "chosen";
  directions: Direction[];
  chosen?: string;
  owner_note?: string;
}

export interface StoryboardInfo {
  storyboard: Storyboard | null;
  directions: Directions | null;
  markdown: string | null;
  approved: boolean;
  build_started: boolean;
}

export interface VideoPrompt {
  title: string;
  prompt: string;
  aspect: "16:9" | "9:16";
  /** 6 to 10 seconds: a short loop. */
  seconds: number;
}

/** Stackee's own Google Flow sign-in (used to make landing page videos in the background). */
export interface FlowStatus {
  chrome_found: boolean;
  signing_in: boolean;
  signed_in: boolean;
  checked_at: string | null;
  busy: boolean;
}

export interface FlowJob {
  id: string;
  project_id: string;
  prompt: string;
  aspect: "16:9" | "9:16";
  status: "queued" | "running" | "done" | "failed";
  step: string;
  error: string;
  created_at: string;
  finished_at: string;
}

export interface BuildArtifact {
  exists: boolean;
  status: "building" | "ready" | null;
  pages: BuildPage[];
  test_accounts: { role: string; email: string; password: string }[];
  /** The build split into small pieces, each checked before it passes. Empty for a landing page and old builds. */
  pieces?: BuildPiece[];
  open_questions: string[];
  markdown: string | null;
  site_exists: boolean;
  installed: boolean;
  preview: PreviewInfo;
  /** The last self-test: every finished page opened logged out and as each test account. */
  check: BuildCheck | null;
  /** The feature tests: does each feature of the plan do what its "done when" lines say. */
  features: FeatureTests | null;
  errors: string[];
  ready: boolean;
}

export interface FeatureTests {
  checked_at: number | null;
  /** Only some tests were run (the builder working on them), not the final run of all. */
  partial: boolean;
  passed: number;
  failed: number;
  skipped: number;
  /** Must-have features with no test yet. */
  missing: { feature: string; name: string }[];
  results: { feature: string; name: string; status: "passed" | "failed" | "skipped"; problem: string; proves: string[] }[];
}

export interface BuildCheck {
  ok: boolean;
  checked_at: number | null;
  /** True when it was the final test: everything done, run on the production build. */
  final?: boolean;
  /** How many API addresses were called. */
  api?: number;
  problems: { page: string; as: string; problem: string }[];
}

export interface GitHubRepo {
  repo: string;
  url: string;
  private: boolean;
  pushed_at: string | null;
}

export interface GitHubAccount {
  connected: boolean;
  login?: string;
  repos?: GitHubRepo[];
  /** The project the account was connected in, when it isn't the one from setup. */
  from_project?: string | null;
  error?: string;
}

export interface GitHubInfo {
  repo: string;
  url: string;
  connected_at: string;
  last_push_at: string | null;
  last_commit: string | null;
  last_error: string | null;
}

export interface VercelInfo {
  username: string;
  connected_at: string;
}

/** GitHub and Vercel accounts already connected to some project: reusable in one click. */
export interface ConnectedAccounts {
  github: { login: string; project_id: string; project_name: string }[];
  vercel: { username: string; project_id: string; project_name: string }[];
}

export interface DeployStep {
  key: "code" | "database" | "upload" | "build" | "check";
  label: string;
  status: "pending" | "running" | "done" | "skipped" | "failed";
  detail: string;
}

/** "UI + dedicated API": the API in Docker on a server the owner controls (Stage 5). */
export interface ApiServerInfo {
  /** The website has an API of its own. */
  available: boolean;
  targets: string[];
  /** The Stage 2 database the API uses (never its address). */
  database: { provider: string; host: string; database: string } | null;
  target: "this_pc" | "ssh";
  /** Your own server: where Stackee signs in with its own key (the public half is shown to add there). */
  server: {
    host: string | null;
    ssh_port: number | null;
    user: string | null;
    public_key: string | null;
    connected: boolean;
  } | null;
  /** The website is online on Vercel: a new API address is given to it too. */
  website_live: boolean;
  port: number;
  auto_update: boolean;
  status: "idle" | "running" | "live" | "failed" | "stopped";
  url: string | null;
  docs_url: string | null;
  steps: {
    key: string;
    label: string;
    status: DeployStep["status"];
    detail: string;
  }[];
  error: string | null;
  log: string | null;
  /** Why the last attempt started: the owner pressed the button, or a change was put online by itself. */
  reason: "owner" | "change" | null;
  live_at: string | null;
  finished_at: string | null;
  /** Stackee changed the API since this version went online. */
  out_of_date: boolean;
  /** The first login the API's production script made (password shown on request, like the website's). */
  first_account_email: string | null;
  /** The API has the script that makes the first login (Stage 5 "Get it ready" writes it). */
  account_script: boolean;
  /** The last read-only test of the live address after it went online. */
  smoke: {
    passed: number;
    total: number;
    signed_in: boolean;
    at: string;
    checks: { name: string; ok: boolean; status: number; detail: string }[];
  } | null;
}

export interface DeploySetting {
  name: string;
  label: string;
  purpose: string;
  help: string;
  required: boolean;
  filled: boolean;
  /** Saved, but its service refused it (Stackee tested it), in plain words. */
  problem?: string | null;
}

export interface DeployArtifact {
  /** docs/05-deploy.json exists: Stackee has looked at the website for going online. */
  exists: boolean;
  status: "preparing" | "ready" | null;
  settings: DeploySetting[];
  /** The website has logins: the owner chooses their own first account. */
  first_account: boolean;
  /** The live site's first login: Stackee makes it (and keeps it to show) instead of asking. */
  first_login?: { email: string; created: boolean; kept: boolean };
  has_database: boolean;
  markdown: string | null;
  deployment: {
    status: "idle" | "running" | "live" | "failed";
    steps: DeployStep[];
    url: string | null;
    error: string | null;
    has_log: boolean;
    started_at: string | null;
    live_at: string | null;
    first_account_email: string | null;
    vercel_project: string | null;
    /** Set while the owner has taken the website offline (paused on Vercel). */
    offline_at: string | null;
    /** Something changed since the website last went online (code, settings or the API's address). */
    changes_waiting: boolean;
  };
  errors: string[];
  ready: boolean;
}

/** A project's pipeline saved for reuse: a new project made from it starts with the same team. */
export interface InstructionFile {
  file: string;
  title: string;
  text: string;
}

export interface StageInstructions {
  files: InstructionFile[];
  helpers: { title: string; description: string; web: boolean; files: InstructionFile[] }[];
}

export interface Template {
  /** Stackee's own five-stage pipeline: always there, can't be renamed or deleted. */
  builtin?: boolean;
  /** A ready-made developer team (backend HARNESSES): offered first on /v2. */
  harness?: boolean;
  id: string;
  name: string;
  description: string;
  created_at: string;
  /** The project it was saved from, as it was named then. */
  source_name: string | null;
  kind: ProjectKind;
  /** The bots it runs, in order (built-in stage keys). */
  bots: { key: string; name: string; does: string; connected: boolean; approval: "ask" | "auto" }[];
  /** The owner's own bots on its canvas. */
  custom: { id: string; name: string; does: string; color: string; icon: string; character?: string; after: string }[];
  /** How many bots have their own account set. */
  accounts: number;
}

export const api = {
  /** The language the owner uses Stackee in; the AI writes in it too (backend owner_lang.py). */
  getLanguage: () => request<{ language: "en" | "ko" }>("/api/language"),
  setLanguage: (language: "en" | "ko") =>
    request<{ language: "en" | "ko" }>("/api/language", { method: "PUT", body: JSON.stringify({ language }) }),
  listProjects: () => request<Project[]>("/api/projects"),
  createProject: (
    name: string,
    kind: ProjectKind = "website",
    setup: StartSetup = "unsure",
    folder?: string | null,
    template?: string | null,
  ) =>
    request<Project>("/api/projects", {
      method: "POST",
      body: JSON.stringify({ name, kind, setup, folder: folder || null, template: template || null }),
    }),
  listTemplates: () => request<Template[]>("/api/templates"),
  /** What one of Stackee's website bots is told on every run, and the helpers that run for it. */
  stageInstructions: (key: string) => request<StageInstructions>(`/api/stages/${encodeURIComponent(key)}/instructions`),
  /** A template's team as the team view lays it out, to add to a running project ("Add a team"). */
  getTemplateView: (id: string) =>
    request<{ name: string; view: Record<string, unknown> }>(`/api/templates/${encodeURIComponent(id)}/view`),
  /** Saves a project's team as it is now (bots, wiring, settings, accounts) to start other projects with. */
  saveTemplate: (projectId: string, name: string, description = "") =>
    request<Template>("/api/templates", {
      method: "POST",
      body: JSON.stringify({ project_id: projectId, name, description }),
    }),
  editTemplate: (id: string, change: { name?: string; description?: string }) =>
    request<Template>(`/api/templates/${id}`, { method: "PATCH", body: JSON.stringify(change) }),
  /** A workflow made on the Workflows page from the bots picked, one after another. */
  createWorkflow: (body: {
    name: string;
    description: string;
    bots: {
      id?: string;
      name: string;
      does: string;
      color: string;
      icon: string;
      character?: string;
      notes: string;
      tools: Record<string, boolean>;
      skills: { name: string; description: string; body: string }[];
    }[];
  }) => request<Template>("/api/templates/new", { method: "POST", body: JSON.stringify(body) }),
  deleteTemplate: (id: string) => request<{ ok: boolean }>(`/api/templates/${id}`, { method: "DELETE" }),
  localInfo: (name = "") => request<LocalInfo>(`/api/local?name=${encodeURIComponent(name)}`),
  /** Opens this computer's folder picker; null when it was cancelled. */
  pickFolder: () => request<{ folder: string | null }>("/api/local/pick-folder", { method: "POST" }),
  /** Folders on the PC, listed by its connector when Stackee is used through the hub (none: the allowed roots). */
  localFolders: (path = "") =>
    request<LocalFolders>(`/api/local/folders?path=${encodeURIComponent(path)}`),
  openFolder: (id: string) => request<{ ok: boolean; folder: string }>(`/api/projects/${id}/open-folder`, { method: "POST" }),
  switchToLanding: (id: string) =>
    request<{ ok: boolean; next: string }>(`/api/projects/${id}/to-landing`, {
      method: "POST",
    }),
  getLandingBrief: (id: string) =>
    request<{
      brief: (LandingBriefInput & { languages: string[] }) | null;
      suggested: {
        business_name: string;
        offer: string;
        location: string;
      } | null;
      locked: boolean;
    }>(`/api/projects/${id}/landing-brief`),
  submitLandingBrief: (id: string, brief: LandingBriefInput) =>
    request<{ ok: boolean; next: string }>(
      `/api/projects/${id}/landing-brief`,
      {
        method: "POST",
        body: JSON.stringify(brief),
      },
    ),
  deleteProject: (id: string) =>
    request<{ ok: boolean }>(`/api/projects/${id}`, { method: "DELETE" }),
  renameProject: (id: string, name: string) =>
    request<{ id: string; name: string }>(`/api/projects/${id}`, { method: "PATCH", body: JSON.stringify({ name }) }),
  getProject: (id: string) => request<ProjectDetail>(`/api/projects/${id}`),
  getMessages: (id: string, stage: string) =>
    request<Message[]>(`/api/projects/${id}/stages/${stage}/messages`),
  sendMessage: (
    id: string,
    stage: string,
    content: string,
    attachments: string[] = [],
  ) =>
    // queue: sent while the bot works, it waits and goes to the bot when it finishes.
    request<{ run_id: string | null; queued?: boolean; message_id?: number }>(
      `/api/projects/${id}/stages/${stage}/messages`,
      {
        method: "POST",
        body: JSON.stringify({ content, attachments, queue: true }),
      },
    ),
  /** Take back a message still waiting for the bot. */
  unqueueMessage: (id: string, stage: string, messageId: number) =>
    request<{ ok: boolean }>(`/api/projects/${id}/stages/${stage}/messages/${messageId}`, { method: "DELETE" }),
  uploadChatFile: async (id: string, file: File) => {
    const body = new FormData();
    body.append("file", file, file.name || "screenshot.png");
    const response = await safeFetch(`${API_URL}/api/projects/${id}/chat-files`, {
      method: "POST",
      body,
    });
    if (!response.ok) {
      const detail = await response.json().catch(() => ({}));
      throw new Error(detail.detail ?? `Upload failed (${response.status})`);
    }
    return (await response.json()) as ChatFile;
  },
  chatFileUrl: (id: string, file: string) =>
    `${API_URL}/api/projects/${id}/chat-files/${encodeURIComponent(file)}`,
  /** No database: writes the simple-site design from the plan and approves Stage 2 at once. */
  chooseSimpleSite: (id: string) =>
    request<{ ok: boolean }>(`/api/projects/${id}/stages/02-database/simple`, {
      method: "POST",
    }),
  /** Start a stage over: clears its outputs and conversation (uploaded files are kept). */
  resetStage: (id: string, stage: string) =>
    request<{ ok: boolean }>(`/api/projects/${id}/stages/${stage}/reset`, {
      method: "POST",
    }),
  getScope: (id: string) =>
    request<ScopeArtifact>(`/api/projects/${id}/stages/01-scope/artifact`).then(
      (a) => ({
        ...a,
        data: a.data ? normalizeScope(a.data) : null,
      }),
    ),
  uploadContentFiles: async (
    id: string,
    index: number,
    item: string,
    files: File[],
  ) => {
    const body = new FormData();
    body.append("item", item);
    files.forEach((file) => body.append("files", file));
    const response = await safeFetch(
      `${API_URL}/api/projects/${id}/stages/01-scope/content/${index}/files`,
      {
        method: "POST",
        body,
      },
    );
    if (!response.ok) {
      const detail = await response.json().catch(() => ({}));
      throw new Error(detail.detail ?? `Upload failed (${response.status})`);
    }
    const a = (await response.json()) as ScopeArtifact;
    return { ...a, data: a.data ? normalizeScope(a.data) : null };
  },
  chooseContent: (
    id: string,
    index: number,
    item: string,
    status: "needed" | "placeholder",
  ) =>
    request<ScopeArtifact>(
      `/api/projects/${id}/stages/01-scope/content/${index}`,
      {
        method: "PUT",
        body: JSON.stringify({ item, status }),
      },
    ).then((a) => ({ ...a, data: a.data ? normalizeScope(a.data) : null })),
  saveScopeDetails: (id: string, details: ScopeDetails) =>
    request<ScopeArtifact>(`/api/projects/${id}/stages/01-scope/details`, {
      method: "PUT",
      body: JSON.stringify(details),
    }).then((a) => ({ ...a, data: a.data ? normalizeScope(a.data) : null })),
  getDatabase: (id: string) =>
    request<DatabaseArtifact>(
      `/api/projects/${id}/stages/02-database/artifact`,
    ),
  listUploads: (id: string) =>
    request<FileProfile[]>(`/api/projects/${id}/uploads`),
  uploadFile: async (id: string, file: File) => {
    const body = new FormData();
    body.append("file", file);
    const response = await safeFetch(`${API_URL}/api/projects/${id}/uploads`, {
      method: "POST",
      body,
    });
    if (!response.ok) {
      const detail = await response.json().catch(() => ({}));
      throw new Error(detail.detail ?? `Upload failed (${response.status})`);
    }
    return (await response.json()) as FileProfile[];
  },
  deleteUpload: (id: string, filename: string) =>
    request<FileProfile[]>(
      `/api/projects/${id}/uploads/${encodeURIComponent(filename)}`,
      { method: "DELETE" },
    ),
  approve: (id: string, stage: string) =>
    request<{ ok: boolean }>(`/api/projects/${id}/stages/${stage}/approve`, {
      method: "POST",
    }),
  reopen: (id: string, stage: string) =>
    request<{ ok: boolean }>(`/api/projects/${id}/stages/${stage}/reopen`, {
      method: "POST",
    }),
  getConnection: (id: string) =>
    request<DbConnection | null>(`/api/projects/${id}/database-connection`),
  /** An existing database to design around in Stage 2 (read only; never where the site's data lives). */
  getSourceDatabase: (id: string) =>
    request<SourceDb | null>(`/api/projects/${id}/source-database`),
  connectSourceDatabase: (id: string, provider: DbProvider, url: string) =>
    request<{ source: SourceDb; uploads: FileProfile[] }>(
      `/api/projects/${id}/source-database`,
      {
        method: "PUT",
        body: JSON.stringify({ provider, url }),
      },
    ),
  disconnectSourceDatabase: (id: string) =>
    request<{ source: null; uploads: FileProfile[] }>(
      `/api/projects/${id}/source-database`,
      { method: "DELETE" },
    ),
  testConnection: (id: string, provider: DbProvider, url: string) =>
    request<ConnectionTest>(`/api/projects/${id}/database-connection/test`, {
      method: "POST",
      body: JSON.stringify({ provider, url }),
    }),
  retestConnection: (id: string) =>
    request<ConnectionTest>(`/api/projects/${id}/database-connection/retest`, {
      method: "POST",
    }),
  saveConnection: (id: string, provider: DbProvider, url: string) =>
    request<DbConnection>(`/api/projects/${id}/database-connection`, {
      method: "PUT",
      body: JSON.stringify({ provider, url }),
    }),
  getDataOverview: (id: string) =>
    request<DataOverview>(`/api/projects/${id}/data`),
  getDataRows: (
    id: string,
    q: {
      table: string;
      source: "db" | "file";
      file?: string;
      sheet?: string;
      offset: number;
      limit: number;
    },
  ) => {
    const params = new URLSearchParams({
      table: q.table,
      source: q.source,
      file: q.file ?? "",
      sheet: q.sheet ?? "",
      offset: String(q.offset),
      limit: String(q.limit),
    });
    return request<DataPage>(`/api/projects/${id}/data/rows?${params}`);
  },
  importSources: (id: string) =>
    request<ImportSources>(`/api/projects/${id}/data/import/sources`),
  importUpload: async (id: string, file: File) => {
    const body = new FormData();
    body.append("file", file);
    const response = await safeFetch(
      `${API_URL}/api/projects/${id}/data/import/file`,
      { method: "POST", body },
    );
    if (!response.ok) {
      const detail = await response.json().catch(() => ({}));
      throw new Error(detail.detail ?? `Upload failed (${response.status})`);
    }
    return (await response.json()) as ImportFile;
  },
  importForget: (id: string, fileId: string) =>
    request<null>(
      `/api/projects/${id}/data/import/file/${encodeURIComponent(fileId)}`,
      { method: "DELETE" },
    ),
  importPlan: (id: string, table: string, source: ImportSource) =>
    request<ImportPlan>(`/api/projects/${id}/data/import/plan`, {
      method: "POST",
      body: JSON.stringify({ table, source }),
    }),
  importCheck: (
    id: string,
    table: string,
    source: ImportSource,
    mapping: ImportMapping[],
  ) =>
    request<ImportCheck>(`/api/projects/${id}/data/import/check`, {
      method: "POST",
      body: JSON.stringify({ table, source, mapping }),
    }),
  importRun: (
    id: string,
    table: string,
    source: ImportSource,
    mapping: ImportMapping[],
  ) =>
    request<ImportJob>(`/api/projects/${id}/data/import/run`, {
      method: "POST",
      body: JSON.stringify({ table, source, mapping }),
    }),
  importStatus: (id: string) =>
    request<ImportJob | null>(`/api/projects/${id}/data/import/status`),
  getConnectionTables: (id: string) =>
    request<{
      design: string[];
      existing: string[];
      other_tables: number;
      supabase_ref: string | null;
    }>(`/api/projects/${id}/database-connection/tables`),
  getSqlPreview: (id: string) =>
    request<{ sql: string }>(
      `/api/projects/${id}/database-connection/sql-preview`,
    ),
  createTables: (id: string) =>
    request<{ created: string[] }>(
      `/api/projects/${id}/database-connection/create-tables`,
      { method: "POST" },
    ),
  deleteConnection: (id: string) =>
    request<{ ok: boolean }>(`/api/projects/${id}/database-connection`, {
      method: "DELETE",
    }),
  getDesign: (id: string) =>
    request<DesignArtifact>(`/api/projects/${id}/stages/03-design/artifact`),
  getDesignPlan: (id: string) =>
    request<DesignPlanInfo>(`/api/projects/${id}/design/plan`),
  approveDesignPlan: (id: string) =>
    request<{ plan: DesignPlan }>(`/api/projects/${id}/design/plan/approve`, {
      method: "POST",
    }),
  reopenDesignPlan: (id: string) =>
    request<{ plan: DesignPlan }>(`/api/projects/${id}/design/plan/reopen`, {
      method: "POST",
    }),
  stopRun: (runId: string) =>
    request<{ ok: boolean }>(`/api/runs/${runId}/stop`, { method: "POST" }),
  getBuild: (id: string) =>
    request<BuildArtifact>(`/api/projects/${id}/stages/04-build/artifact`),
  getBuildSetup: (id: string) =>
    request<BuildSetup>(`/api/projects/${id}/build/setup`),
  putBuildSetup: (id: string, choice: BuildSetupChoice) =>
    request<BuildSetup>(`/api/projects/${id}/build/setup`, {
      method: "PUT",
      body: JSON.stringify(choice),
    }),
  uploadLandingVideo: async (id: string, file: File) => {
    const body = new FormData();
    body.append("file", file);
    const response = await safeFetch(
      `${API_URL}/api/projects/${id}/build/landing-video`,
      { method: "POST", body },
    );
    if (!response.ok) {
      const detail = await response.json().catch(() => ({}));
      throw new Error(
        errorText(detail.detail) || `Upload failed (${response.status})`,
      );
    }
    return (await response.json()) as BuildSetup;
  },
  getStoryboard: (id: string) =>
    request<StoryboardInfo>(`/api/projects/${id}/build/storyboard`),
  chooseDirection: (id: string, direction: string, note: string) =>
    request<StoryboardInfo>(`/api/projects/${id}/build/directions/choose`, {
      method: "POST",
      body: JSON.stringify({ id: direction, note }),
    }),
  approveStoryboard: (id: string) =>
    request<StoryboardInfo>(`/api/projects/${id}/build/storyboard/approve`, {
      method: "POST",
    }),
  getFlow: () => request<FlowStatus>(`/api/flow`),
  flowSignIn: () =>
    request<FlowStatus>(`/api/flow/sign-in`, { method: "POST" }),
  flowCheck: () => request<FlowStatus>(`/api/flow/check`, { method: "POST" }),
  generateLandingVideo: (id: string, p: VideoPrompt) =>
    request<FlowJob>(`/api/projects/${id}/build/landing-video/generate`, {
      method: "POST",
      body: JSON.stringify({
        prompt: p.prompt,
        aspect: p.aspect,
        seconds: p.seconds,
      }),
    }),
  landingVideoJobs: (id: string) =>
    request<FlowJob[]>(`/api/projects/${id}/build/landing-video/jobs`),
  deleteLandingVideo: (id: string) =>
    request<BuildSetup>(`/api/projects/${id}/build/landing-video`, {
      method: "DELETE",
    }),
  /** Skip UI Design and build a landing page instead (Stage 4 designs it). */
  skipDesign: (id: string) =>
    request<{ ok: boolean }>(`/api/projects/${id}/design/skip`, {
      method: "POST",
    }),
  getTeam: (id: string) =>
    request<TeamInfo | null>(`/api/projects/${id}/build/team`),
  startTeam: (id: string, retryBlocked = false) =>
    request<TeamInfo>(`/api/projects/${id}/build/team/start`, {
      method: "POST",
      body: JSON.stringify({ retry_blocked: retryBlocked }),
    }),
  pauseTeam: (id: string) =>
    request<TeamInfo | null>(`/api/projects/${id}/build/team/pause`, {
      method: "POST",
    }),
  getPreview: (id: string) =>
    request<PreviewInfo>(`/api/projects/${id}/build/preview`),
  startPreview: (id: string) =>
    request<PreviewInfo>(`/api/projects/${id}/build/preview/start`, {
      method: "POST",
    }),
  previewAccess: () => request<PreviewAccess>("/api/access/preview"),
  stopPreview: (id: string) =>
    request<PreviewInfo>(`/api/projects/${id}/build/preview/stop`, {
      method: "POST",
    }),
  runCheck: (id: string) =>
    request<{ check: BuildCheck | null }>(`/api/projects/${id}/build/screens`, {
      method: "POST",
    }),
  getGitHub: (id: string) =>
    request<GitHubInfo | null>(`/api/projects/${id}/github`),
  /** `token`, `fromProject` (reuse the account connected there) or `opts.account` (the owner's GitHub
   * account from setup). `repo` may be just a name. `opts.new`: refuse a repository that already exists. */
  connectGitHub: (id: string, repo: string, token: string, fromProject?: string, opts?: { account?: boolean; new?: boolean }) =>
    request<GitHubInfo>(`/api/projects/${id}/github`, {
      method: "PUT",
      body: JSON.stringify({ repo, token, from_project: fromProject ?? null, from_account: !!opts?.account, new: !!opts?.new }),
    }),
  /** The owner's GitHub account (from setup, else the newest project's) and the repositories it can save to. */
  getGitHubAccount: () => request<GitHubAccount>("/api/github/account"),
  /** Setup: GitHub checks the token first; then bots and every project use this account. */
  saveGitHubAccount: (token: string) =>
    request<GitHubAccount>("/api/github/account", { method: "PUT", body: JSON.stringify({ token }) }),
  getConnectors: () => request<ConnectedAccounts>("/api/connectors"),
  disconnectGitHub: (id: string) =>
    request<null>(`/api/projects/${id}/github`, { method: "DELETE" }),
  pushGitHub: (id: string) =>
    request<GitHubInfo>(`/api/projects/${id}/github/push`, { method: "POST" }),
  getApiServer: (id: string) =>
    request<ApiServerInfo>(`/api/projects/${id}/api-server`),
  saveApiServer: (
    id: string,
    body: {
      target?: string;
      port?: number;
      auto_update?: boolean;
      ssh_host?: string;
      ssh_port?: number;
      ssh_user?: string;
    },
  ) =>
    request<ApiServerInfo>(`/api/projects/${id}/api-server`, {
      method: "PUT",
      body: JSON.stringify(body),
    }),
  apiServerKey: (id: string) =>
    request<{ public_key: string }>(`/api/projects/${id}/api-server/ssh-key`, {
      method: "POST",
    }),
  deployApiServer: (id: string) =>
    request<ApiServerInfo>(`/api/projects/${id}/api-server/deploy`, {
      method: "POST",
    }),
  stopApiServer: (id: string) =>
    request<ApiServerInfo>(`/api/projects/${id}/api-server/stop`, {
      method: "POST",
    }),
  getDeploy: (id: string) =>
    request<DeployArtifact>(`/api/projects/${id}/stages/05-deploy/artifact`),
  getVercel: (id: string) =>
    request<VercelInfo | null>(`/api/projects/${id}/vercel`),
  connectVercel: (id: string, token: string, fromProject?: string) =>
    request<VercelInfo>(`/api/projects/${id}/vercel`, {
      method: "PUT",
      body: JSON.stringify({ token, from_project: fromProject ?? null }),
    }),
  disconnectVercel: (id: string) =>
    request<null>(`/api/projects/${id}/vercel`, { method: "DELETE" }),
  takeOffline: (id: string) =>
    request<DeployArtifact>(`/api/projects/${id}/deploy/offline`, {
      method: "POST",
    }),
  backOnline: (id: string) =>
    request<DeployArtifact>(`/api/projects/${id}/deploy/back-online`, {
      method: "POST",
    }),
  saveDeploySettings: (id: string, values: Record<string, string>) =>
    request<DeployArtifact>(`/api/projects/${id}/deploy/settings`, {
      method: "PUT",
      body: JSON.stringify({ values }),
    }),
  getFirstLogin: (id: string) =>
    request<{ email: string; password: string }>(
      `/api/projects/${id}/deploy/first-login`,
    ),
  getDeployQuick: (id: string) => request<DeployQuick>(`/api/projects/${id}/deploy/quick`),
  goOnline: (
    id: string,
    owner: { email: string; name: string; password: string } | null,
  ) =>
    request<{ ok: boolean }>(`/api/projects/${id}/deploy`, {
      method: "POST",
      body: JSON.stringify({ owner }),
    }),
  getDesignKit: (id: string) =>
    request<DesignKit>(`/api/projects/${id}/design-kit`),
  getStitch: () => request<StitchStatus>("/api/stitch"),
  connectStitch: (key: string) =>
    request<StitchStatus>("/api/stitch", {
      method: "PUT",
      body: JSON.stringify({ key }),
    }),
  disconnectStitch: () =>
    request<StitchStatus>("/api/stitch", { method: "DELETE" }),
  putDesignKit: (
    id: string,
    settings: Pick<
      DesignKit,
      | "colors"
      | "style_notes"
      | "avoid"
      | "mockup_format"
      | "showcase_3d"
      | "design_engine"
    >,
  ) =>
    request<DesignKit>(`/api/projects/${id}/design-kit`, {
      method: "PUT",
      body: JSON.stringify(settings),
    }),
  listSources: (id: string) =>
    request<SourceDoc[]>(`/api/projects/${id}/sources`),
  uploadSource: async (id: string, file: File) => {
    const body = new FormData();
    body.append("file", file);
    const response = await safeFetch(`${API_URL}/api/projects/${id}/sources`, {
      method: "POST",
      body,
    });
    if (!response.ok) {
      const detail = await response.json().catch(() => ({}));
      throw new Error(detail.detail ?? `Upload failed (${response.status})`);
    }
    return (await response.json()) as SourceDoc;
  },
  /** Opens a website (the owner's or one they like) and saves its text and a screenshot for the plan. */
  addSourceLink: (id: string, url: string) =>
    request<{ name: string; url: string; title: string }>(
      `/api/projects/${id}/sources/link`,
      {
        method: "POST",
        body: JSON.stringify({ url }),
      },
    ),
  deleteSource: (id: string, file: string) =>
    request<SourceDoc[]>(
      `/api/projects/${id}/sources/${encodeURIComponent(file)}`,
      { method: "DELETE" },
    ),
  uploadDesignFile: async (
    id: string,
    kind: DesignFileKind,
    file: File,
    tag: PhotoTag = "other",
  ) => {
    const body = new FormData();
    body.append("kind", kind);
    body.append("tag", tag);
    body.append("file", file);
    const response = await safeFetch(
      `${API_URL}/api/projects/${id}/design-kit/files`,
      { method: "POST", body },
    );
    if (!response.ok) {
      const detail = await response.json().catch(() => ({}));
      throw new Error(detail.detail ?? `Upload failed (${response.status})`);
    }
    return (await response.json()) as DesignKit;
  },
  tagDesignPhoto: (id: string, file: string, tag: PhotoTag) =>
    request<DesignKit>(
      `/api/projects/${id}/design-kit/photos/${encodeURIComponent(file)}`,
      {
        method: "PATCH",
        body: JSON.stringify({ tag }),
      },
    ),
  deleteDesignFile: (id: string, kind: DesignFileKind, file: string) =>
    request<DesignKit>(
      `/api/projects/${id}/design-kit/files/${kind}/${encodeURIComponent(file)}`,
      { method: "DELETE" },
    ),
  /** Mockups and the owner's images, served by the backend (mockups go in a sandboxed iframe). */
  stitchOriginalUrl: (id: string, name: string) =>
    `${API_URL}/api/projects/${id}/design/stitch/${encodeURIComponent(name)}`,
  previewUrl: (id: string, path: string) =>
    `${API_URL}/api/projects/${id}/preview/${path}`,
  downloadUrl: (id: string) => `${API_URL}/api/projects/${id}/download`,
  /** A custom bot's output: its report (Markdown) or its task board (JSON). */
  botImageUrl: (id: string, key: string, file: string, download = false, version?: number) =>
    `${API_URL}/api/projects/${id}/bots/${encodeURIComponent(key)}/images/${encodeURIComponent(file)}?${new URLSearchParams({
      ...(download ? { download: "1" } : {}),
      ...(version ? { v: String(version) } : {}),
    })}`,
  getBotBrowser: (id: string, key: string) => request<BotBrowser>(`/api/projects/${id}/bots/${encodeURIComponent(key)}/browser`),
  /** One picture of the bot's browser as it is now (the live view asks again and again). */
  botBrowserFrameUrl: (id: string, key: string, n: number) =>
    `${API_URL}/api/projects/${id}/bots/${encodeURIComponent(key)}/browser/frame?n=${n}`,
  botBrowserStreamUrl: (id: string, key: string, n: number) =>
    `${API_URL}/api/projects/${id}/bots/${encodeURIComponent(key)}/browser/stream?n=${n}`,
  botBrowserShotUrl: (id: string, key: string, name: string) =>
    `${API_URL}/api/projects/${id}/bots/${encodeURIComponent(key)}/browser/shots/${encodeURIComponent(name)}`,
  botBrowserInput: (id: string, key: string, body: BrowserInput) =>
    request<{ ok: boolean }>(`/api/projects/${id}/bots/${encodeURIComponent(key)}/browser/input`, {
      method: "POST",
      body: JSON.stringify(body),
    }),
  answerBotBrowser: (id: string, key: string, body: { id: string; answer: "done" | "approved" | "declined"; note?: string }) =>
    request<{ ok: boolean }>(`/api/projects/${id}/bots/${encodeURIComponent(key)}/browser/answer`, {
      method: "POST",
      body: JSON.stringify(body),
    }),
  /** During a hand-over: open the bot's own browser as a normal window on the owner's screen, to sign in there. */
  windowBotBrowser: (id: string, key: string, askId: string) =>
    request<{ ok: boolean }>(`/api/projects/${id}/bots/${encodeURIComponent(key)}/browser/window`, {
      method: "POST",
      body: JSON.stringify({ id: askId }),
    }),
  openBotBrowser: (id: string, key: string) =>
    request<{ ok: boolean }>(`/api/projects/${id}/bots/${encodeURIComponent(key)}/browser/open`, { method: "POST" }),
  /** Whether bots can have a computer here (Docker and the image), and the image set-up's progress. */
  sandboxStatus: () => request<SandboxStatus>("/api/sandbox"),
  setUpSandbox: () => request<SandboxBuild>("/api/sandbox/setup", { method: "POST" }),
  /** What a bot changed in the website and the API since it started, waiting for the owner's OK. */
  botChanges: (id: string, key: string) =>
    request<{ files: DiffFile[]; since: string | null; undone: { at: string; files: number } | null }>(
      `/api/projects/${id}/bots/${encodeURIComponent(key)}/changes`,
    ),
  undoBotChanges: (id: string, key: string) =>
    request<{ ok: boolean; files: number }>(`/api/projects/${id}/bots/${encodeURIComponent(key)}/changes/undo`, { method: "POST" }),
  resetComputer: (id: string) => request<{ ok: boolean }>(`/api/projects/${id}/computer/reset`, { method: "POST" }),
  closeBotBrowser: (id: string, key: string) =>
    request<{ ok: boolean }>(`/api/projects/${id}/bots/${encodeURIComponent(key)}/browser/close`, { method: "POST" }),
  /** A screenshot the bot took with its browser, in `docs/bots/<key>/browser/`. */
  botBrowserFileUrl: (id: string, key: string, file: string) =>
    `${API_URL}/api/projects/${id}/bots/${encodeURIComponent(key)}/browser-files/${encodeURIComponent(file)}`,
  botDownloadUrl: (id: string, key: string, kind: "report" | "board") =>
    `${API_URL}/api/projects/${id}/bots/${encodeURIComponent(key)}/download/${kind}`,
  getBotArtifact: (id: string, key: string) =>
    request<BotArtifact>(`/api/projects/${id}/stages/${encodeURIComponent(key)}/artifact`),
  getRepo: (id: string) => request<RepoInfo>(`/api/projects/${id}/repo`),
  repoBranches: (id: string, fresh = false) =>
    request<RepoBranches>(`/api/projects/${id}/repo/branches${fresh ? "?fresh=1" : ""}`),
  connectRepo: (id: string, body: { repo: string; token: string; branch: string; new?: boolean }) =>
    request<RepoInfo>(`/api/projects/${id}/repo`, { method: "PUT", body: JSON.stringify(body) }),
  pullRepo: (id: string) => request<RepoInfo>(`/api/projects/${id}/repo/pull`, { method: "POST" }),
  pullRequest: (id: string, pr: number) => request<PullRequestView>(`/api/projects/${id}/pull-requests/${pr}`),
  pullRequests: (id: string) => request<{ pull_requests: PullRequestView[] }>(`/api/projects/${id}/pull-requests`),
  pullRequestFiles: (id: string, pr: number) =>
    request<{ files: DiffFile[] }>(`/api/projects/${id}/pull-requests/${pr}/files`).then((r) => r.files),
  /** The repository copy's changes not saved to GitHub yet (a bot's work before it's approved). */
  repoChanges: (id: string, bot?: string) =>
    request<{ repo: string | null; branch: string | null; files: DiffFile[] }>(
      `/api/projects/${id}/repo/changes${bot ? `?bot=${encodeURIComponent(bot)}` : ""}`,
    ),
  mergePullRequest: (id: string, pr: number) =>
    request<PullRequestView>(`/api/projects/${id}/pull-requests/${pr}/merge`, { method: "POST" }),
  closePullRequest: (id: string, pr: number) =>
    request<PullRequestView>(`/api/projects/${id}/pull-requests/${pr}/close`, { method: "POST" }),
  askPullRequestChanges: (id: string, pr: number, text: string) =>
    request<PullRequestView>(`/api/projects/${id}/pull-requests/${pr}/changes`, {
      method: "POST",
      body: JSON.stringify({ text }),
    }),
  setRepoSaveMode: (id: string, mode: RepoSaveMode) =>
    request<RepoInfo>(`/api/projects/${id}/repo/save-mode`, { method: "PUT", body: JSON.stringify({ mode }) }),
  disconnectRepo: (id: string) => request<RepoInfo>(`/api/projects/${id}/repo`, { method: "DELETE" }),
  getKeys: (id: string) => request<ProjectKeys>(`/api/projects/${id}/keys`),
  setKeys: (id: string, values: Record<string, string>) =>
    request<ProjectKeys>(`/api/projects/${id}/keys`, {
      method: "PUT",
      body: JSON.stringify({ values }),
    }),
  addKey: (
    id: string,
    key: { name: string; purpose: string; secret: boolean; value: string },
  ) =>
    request<ProjectKeys>(`/api/projects/${id}/keys`, {
      method: "POST",
      body: JSON.stringify(key),
    }),
  editKey: (
    id: string,
    name: string,
    key: { name: string; purpose: string; secret: boolean },
  ) =>
    request<ProjectKeys>(
      `/api/projects/${id}/keys/${encodeURIComponent(name)}`,
      {
        method: "PATCH",
        body: JSON.stringify(key),
      },
    ),
  removeKey: (id: string, name: string) =>
    request<ProjectKeys>(
      `/api/projects/${id}/keys/${encodeURIComponent(name)}`,
      { method: "DELETE" },
    ),
  getClaudeAccounts: () => request<ClaudeAccounts>("/api/claude/accounts"),
  addClaudeAccount: (name: string, token: string) =>
    request<ClaudeAccounts>("/api/claude/accounts", {
      method: "POST",
      body: JSON.stringify({ name, token }),
    }),
  /** Starts the claude.ai sign-in: the link to open; the code claude.ai then shows goes to finishClaudeSignIn. */
  startClaudeSignIn: () => request<{ id: string; url: string }>("/api/claude/signin", { method: "POST" }),
  finishClaudeSignIn: (id: string, code: string) =>
    request<ClaudeAccounts>(`/api/claude/signin/${encodeURIComponent(id)}`, {
      method: "POST",
      body: JSON.stringify({ code }),
    }),
  cancelClaudeSignIn: (id: string) =>
    request<{ ok: boolean }>(`/api/claude/signin/${encodeURIComponent(id)}`, { method: "DELETE" }),
  chooseClaudeAccount: (id: string | null) =>
    request<ClaudeAccounts>("/api/claude/accounts/active", {
      method: "PUT",
      body: JSON.stringify({ id }),
    }),
  removeClaudeAccount: (id: string) =>
    request<ClaudeAccounts>(`/api/claude/accounts/${id}`, { method: "DELETE" }),
  getOpenAIAccounts: () => request<OpenAIAccounts>("/api/openai/accounts"),
  getServices: () => request<{ connectors: Connector[] }>("/api/services"),
  addService: (details: ConnectorDetails) =>
    // id: the entry added, or the empty one a Google sign-in that didn't finish left (reused: true).
    request<{ connectors: Connector[]; id?: string; reused?: boolean }>("/api/services", { method: "POST", body: JSON.stringify(details) }),
  changeService: (id: string, details: ConnectorDetails) =>
    request<{ connectors: Connector[] }>(`/api/services/${id}`, { method: "PUT", body: JSON.stringify(details) }),
  setServiceValues: (id: string, values: Record<string, string | null>) =>
    request<{ connectors: Connector[] }>(`/api/services/${id}/values`, { method: "PUT", body: JSON.stringify({ values }) }),
  /** Sets a token, adding the key it travels in when the connector has none (or copies a project's GitHub token). */
  setServiceToken: (id: string, body: { key: string; value?: string; github_project?: string }) =>
    request<{ connectors: Connector[] }>(`/api/services/${id}/token`, { method: "PUT", body: JSON.stringify(body) }),
  removeService: (id: string) => request<{ connectors: Connector[] }>(`/api/services/${id}`, { method: "DELETE" }),
  /** The service's own sign-in page, to open in a small window (service_signin.py). */
  signInService: (id: string) => request<{ url: string }>(`/api/services/${id}/signin`, { method: "POST" }),
  signOutService: (id: string) => request<{ ok: boolean }>(`/api/services/${id}/signin`, { method: "DELETE" }),
  kakaoFriends: (id: string) => request<KakaoFriends>(`/api/services/${id}/kakao`),
  getKakaoApp: () => request<{ builtin: boolean }>("/api/kakao-app"),
  getGoogleApp: () => request<GoogleApp>(`/api/google-app`),
  setGoogleApp: (client_id: string, client_secret: string) =>
    request<GoogleApp>(`/api/google-app`, { method: "PUT", body: JSON.stringify({ client_id, client_secret }) }),
  removeGoogleApp: () => request<GoogleApp>(`/api/google-app`, { method: "DELETE" }),
  /** Connect to a connector's service and list its tools (the last 10 minutes' answer unless fresh). */
  serviceTools: (id: string, fresh = false) => request<ConnectorCheck>(`/api/services/${id}/tools${fresh ? "?fresh=true" : ""}`),
  getAutomations: (projectId?: string) =>
    request<Automations>(`/api/automations${projectId ? `?project_id=${encodeURIComponent(projectId)}` : ""}`),
  addAutomation: (a: AutomationDetails) => request<Automations>("/api/automations", { method: "POST", body: JSON.stringify(a) }),
  changeAutomation: (id: string, a: AutomationDetails) =>
    request<Automations>(`/api/automations/${id}`, { method: "PUT", body: JSON.stringify(a) }),
  removeAutomation: (id: string) => request<Automations>(`/api/automations/${id}`, { method: "DELETE" }),
  runAutomation: (id: string) =>
    request<Automations & { status: AutomationRun["status"]; note: string }>(`/api/automations/${id}/run`, { method: "POST" }),
  getSkillLibrary: () => request<SkillLibrary>("/api/skill-library"),
  addLibrarySkill: (body: string) => request<SkillLibrary>("/api/skill-library", { method: "POST", body: JSON.stringify({ body }) }),
  changeLibrarySkill: (id: string, change: { body?: string; enabled?: boolean }) =>
    request<SkillLibrary>(`/api/skill-library/${id}`, { method: "PUT", body: JSON.stringify(change) }),
  removeLibrarySkill: (id: string) => request<SkillLibrary>(`/api/skill-library/${id}`, { method: "DELETE" }),
  savePlaybook: (id: string, body: string) =>
    request<SkillLibrary>(`/api/skill-library/suggestions/${id}/save`, { method: "POST", body: JSON.stringify({ body }) }),
  dismissPlaybook: (id: string) => request<SkillLibrary>(`/api/skill-library/suggestions/${id}/dismiss`, { method: "POST" }),
  lookForPlaybooks: () => request<SkillLibrary & { found: number; note: string | null }>("/api/skill-library/look", { method: "POST" }),
  setPlaybookWatch: (on: boolean) => request<SkillLibrary>("/api/skill-library-watch", { method: "PUT", body: JSON.stringify({ on }) }),
  getOpenAIModels: () => request<{ models: OpenAIModel[] }>("/api/openai/models"),
  /** A saved bot run on its own: its own hidden project (made the first time), and its key there. */
  openSoloBot: (bot: {
    bot_id: string;
    name: string;
    does: string;
    color: string;
    icon: string;
    notes?: string;
    tools?: Record<string, boolean>;
    skills?: { name: string; description: string; body: string; enabled: boolean }[];
  }) => request<{ project_id: string; bot: string }>("/api/solo-bots", { method: "POST", body: JSON.stringify(bot) }),
  /** Every bot made in a project, to run on its own too (an independent copy). */
  listProjectBots: () => request<ProjectBot[]>("/api/bots"),
  /** A bot's file access (its own, else the project's); without a bot, the project's. */
  getChatAccess: (projectId: string, bot?: string) =>
    request<ChatAccess>(`/api/projects/${projectId}/access${bot ? `?bot=${encodeURIComponent(bot)}` : ""}`),
  setChatAccess: (projectId: string, access: ChatAccess, bot?: string) =>
    request<ChatAccess>(`/api/projects/${projectId}/access${bot ? `?bot=${encodeURIComponent(bot)}` : ""}`, {
      method: "PUT",
      body: JSON.stringify(access),
    }),
  addOpenAIAccount: (name: string, key: string) =>
    request<OpenAIAccounts>("/api/openai/accounts", { method: "POST", body: JSON.stringify({ name, key }) }),
  removeOpenAIAccount: (id: string) => request<OpenAIAccounts>(`/api/openai/accounts/${id}`, { method: "DELETE" }),
  startOpenAILogin: (name: string) =>
    request<OpenAILogin>("/api/openai/logins", { method: "POST", body: JSON.stringify({ name }) }),
  getOpenAILogin: (id: string) => request<OpenAILogin>(`/api/openai/logins/${id}`),
  cancelOpenAILogin: (id: string) => request<{ ok: boolean }>(`/api/openai/logins/${id}`, { method: "DELETE" }),
  getLead: (id: string) => request<LeadInfo>(`/api/projects/${id}/lead`),
  leadChats: () => request<LeadChatSummary[]>(`/api/lead/chats`),
  soloChats: () => request<SoloChatSummary[]>(`/api/solo-bots/chats`),
  /** Compact context: each bot keeps a short summary of its conversation, so later runs use fewer tokens. */
  compactProject: (id: string) =>
    request<{ compacted: number; skipped: number; failed: number }>(`/api/projects/${id}/compact`, { method: "POST" }),
  /** Delete history: the team chat's messages go and the lead forgets them. The team's setup stays. */
  deleteTeamHistory: (id: string) => request<LeadInfo & { deleted: number }>(`/api/projects/${id}/lead/messages`, { method: "DELETE" }),
  cancelLeadTask: (id: string, taskId: number) =>
    request<LeadInfo>(`/api/projects/${id}/lead/tasks/${taskId}`, { method: "DELETE" }),
  /** "Let the lead decide": the lead answers the waiting bot's questions it can, for the owner. */
  leadDecide: (id: string) => request<LeadInfo>(`/api/projects/${id}/lead/decide`, { method: "POST" }),
  tellLead: (id: string, content: string, attachments: string[] = []) =>
    request<LeadInfo>(`/api/projects/${id}/lead/messages`, {
      method: "POST",
      body: JSON.stringify({ content, attachments }),
    }),
  /** The team as saved on the server, with the layout every browser opens the team view with. */
  getTeamLayout: (id: string) =>
    request<{ mode: LeadMode; bots: TeamBotConfig[]; view: Record<string, unknown> | null }>(`/api/projects/${id}/team`),
  setTeam: (id: string, team: { mode: LeadMode; bots: TeamBotConfig[]; view?: Record<string, unknown> }) =>
    request<LeadInfo>(`/api/projects/${id}/team`, { method: "PUT", body: JSON.stringify(team) }),
  /** The project's shared memory: the notes the lead keeps for the whole team. */
  getMemory: (id: string) => request<{ notes: MemoryNote[]; file: string; limit: number }>(`/api/projects/${id}/memory`),
  addMemory: (id: string, note: { kind: MemoryKind; text: string }) =>
    request<MemoryNote>(`/api/projects/${id}/memory`, { method: "POST", body: JSON.stringify(note) }),
  editMemory: (id: string, noteId: number, note: { kind?: MemoryKind; text?: string }) =>
    request<MemoryNote>(`/api/projects/${id}/memory/${noteId}`, { method: "PATCH", body: JSON.stringify(note) }),
  removeMemory: (id: string, noteId: number) =>
    request<{ ok: boolean }>(`/api/projects/${id}/memory/${noteId}`, { method: "DELETE" }),
  getBotAccounts: (id: string) => request<BotAccounts>(`/api/projects/${id}/bot-accounts`),
  setBotAccount: (id: string, bot: string, accountId: string | null) =>
    request<BotAccounts>(`/api/projects/${id}/bot-accounts`, {
      method: "PUT",
      body: JSON.stringify({ bot, account_id: accountId }),
    }),
  getChief: () => request<ChiefChat>("/api/chief"),
  getActivity: () => request<{ items: ActivityItem[]; days: number }>("/api/activity"),
  getFiles: () => request<{ files: HubFile[] }>("/api/files"),
  tellChief: (content: string, attachments: string[] = []) =>
    request<ChiefChat>("/api/chief/messages", { method: "POST", body: JSON.stringify({ content, attachments }) }),
  /** A file for the owner's next message to the Chief: sent with it by its stored name. */
  uploadChiefFile: async (file: File) => {
    const body = new FormData();
    body.append("file", file, file.name || "screenshot.png");
    const response = await safeFetch(`${API_URL}/api/chief/files`, { method: "POST", body });
    if (!response.ok) {
      const detail = await response.json().catch(() => ({}));
      throw new Error(detail.detail ?? `Upload failed (${response.status})`);
    }
    return (await response.json()) as ChatFile;
  },
  chiefFileUrl: (file: string) => `${API_URL}/api/chief/files/${encodeURIComponent(file)}`,
  /** The daily brief and what can't wait: when the Chief tells the owner (owner_inbox.py). */
  getBrief: () => request<BriefSettings>(`/api/brief`),
  setBrief: (body: Partial<BriefSettings>) =>
    request<BriefSettings>(`/api/brief`, { method: "PUT", body: JSON.stringify(body) }),
  briefNow: () => request<{ sent: boolean }>(`/api/brief/now`, { method: "POST" }),
  /** The ids of what waits on the owner right now (the Chief's chat folds the rest of its cards). */
  stillWaiting: () => request<{ ids: string[] }>(`/api/brief/waiting`),
  getCheckin: () => request<CheckinSettings>(`/api/checkin`),
  setCheckin: (body: Partial<Omit<CheckinSettings, "last_at">>) =>
    request<CheckinSettings>(`/api/checkin`, { method: "PUT", body: JSON.stringify(body) }),
  checkinNow: () => request<{ sent: boolean; found: number }>(`/api/checkin/now`, { method: "POST" }),
  /** Whether the Chief's chat changed since `stamp` was read (cheap; polled by the open chat). */
  chiefStamp: () => request<{ stamp: string; busy: boolean }>(`/api/chief/stamp`),
  ownerChrome: () => request<OwnerChrome>(`/api/owner-chrome`),
  /** A new pairing code for the extension, shown once. */
  pairOwnerChrome: () => request<OwnerChrome & { code: string }>(`/api/owner-chrome/pair`, { method: "POST" }),
  unpairOwnerChrome: () => request<OwnerChrome>(`/api/owner-chrome/pair`, { method: "DELETE" }),
  listLogins: () => request<{ logins: SavedLogin[]; problem: string | null }>(`/api/vault`),
  addLogin: (body: { name: string; site: string; username: string; password: string }) =>
    request<SavedLogin>(`/api/vault`, { method: "POST", body: JSON.stringify(body) }),
  removeLogin: (id: string) => request<{ ok: boolean }>(`/api/vault/${id}`, { method: "DELETE" }),
  listServers: () => request<OwnerServer[]>(`/api/servers`),
  /** Settings, Use from anywhere: this PC on the owner's hub account, and the folders other devices may browse. */
  hubLink: () => request<HubLink>("/api/hub-link"),
  hubLinkPair: (hub: string, code: string) =>
    request<HubLink>("/api/hub-link/pair", { method: "POST", body: JSON.stringify({ hub, code }) }),
  hubLinkDisconnect: () => request<HubLink>("/api/hub-link/disconnect", { method: "POST" }),
  hubLinkAddFolder: () => request<HubLink>("/api/hub-link/folders/add", { method: "POST" }),
  hubLinkRemoveFolder: (folder: string) =>
    request<HubLink>("/api/hub-link/folders/remove", { method: "POST", body: JSON.stringify({ folder }) }),
  addServer: (body: { name: string; host: string; port: number; user: string }) =>
    request<OwnerServer>(`/api/servers`, { method: "POST", body: JSON.stringify(body) }),
  changeServer: (id: string, body: { name: string; host: string; port: number; user: string }) =>
    request<OwnerServer>(`/api/servers/${id}`, { method: "PUT", body: JSON.stringify(body) }),
  removeServer: (id: string) => request<{ ok: boolean }>(`/api/servers/${id}`, { method: "DELETE" }),
  testServer: (id: string) =>
    request<{ ok: boolean; who?: string; sudo?: string[]; sudo_problem?: string; problem?: string }>(`/api/servers/${id}/test`, { method: "POST" }),
  listSends: (q: { project_id?: string; bot?: string } = {}) =>
    request<SendRequest[]>(`/api/sends?${new URLSearchParams(Object.entries(q).filter(([, v]) => v) as [string, string][])}`),
  answerSend: (id: number, allow: boolean) =>
    request<SendRequest>(`/api/sends/${id}/answer`, { method: "POST", body: JSON.stringify({ allow }) }),
  closeSend: (id: number) => request<{ ok: boolean }>(`/api/sends/${id}/close`, { method: "POST" }),
  serverCommands: (q: { status?: string; project_id?: string; bot?: string; limit?: number } = {}) =>
    request<ServerCommand[]>(
      `/api/server-commands?${new URLSearchParams(Object.entries(q).filter(([, v]) => v !== undefined && v !== "").map(([k, v]) => [k, String(v)]))}`,
    ),
  answerServerCommand: (id: number, allow: boolean) =>
    request<ServerCommand>(`/api/server-commands/${id}/answer`, { method: "POST", body: JSON.stringify({ allow }) }),
  /** The project's ERP (backend erp.py): started in Docker on this PC, or the owner's own ERPNext connected. */
  getErp: (projectId: string) => request<ErpStatus>(`/api/projects/${projectId}/erp`),
  startErp: (projectId: string, body: { company: string; country: string; currency: string; fy_start: string }) =>
    request<ErpStatus>(`/api/projects/${projectId}/erp/start`, { method: "POST", body: JSON.stringify(body) }),
  retryErp: (projectId: string) => request<ErpStatus>(`/api/projects/${projectId}/erp/retry`, { method: "POST" }),
  stopErp: (projectId: string) => request<ErpStatus>(`/api/projects/${projectId}/erp/stop`, { method: "POST" }),
  connectErp: (projectId: string, body: { url: string; api_key: string; api_secret: string }) =>
    request<ErpStatus>(`/api/projects/${projectId}/erp/connect`, { method: "POST", body: JSON.stringify(body) }),
  /** Forgets a connected ERPNext (the owner's own); its data stays where it runs. */
  forgetErp: (projectId: string) => request<ErpStatus>(`/api/projects/${projectId}/erp`, { method: "DELETE" }),
  /** The Administrator sign-in of an ERP Stackee runs, for the owner only. */
  openErp: (projectId: string) => request<{ url: string }>(`/api/projects/${projectId}/erp/open`, { method: "POST" }),
  erpLogin: (projectId: string) => request<{ user: string; password: string; url: string }>(`/api/projects/${projectId}/erp/login`),
  listErpRequests: (q: { project_id?: string; status?: string; limit?: number } = {}) =>
    request<ErpRequest[]>(
      `/api/erp-requests?${new URLSearchParams(Object.entries(q).filter(([, v]) => v !== undefined && v !== "").map(([k, v]) => [k, String(v)]))}`,
    ),
  answerErpRequest: (id: number, approve: boolean) =>
    request<ErpRequest>(`/api/erp-requests/${id}/answer`, { method: "POST", body: JSON.stringify({ approve }) }),
  getPhone: () => request<PhoneSettings>(`/api/phone`),
  setPhone: (body: Partial<PhoneSettings>) =>
    request<PhoneSettings>(`/api/phone`, { method: "PUT", body: JSON.stringify(body) }),
  pairPhone: () => request<PhoneSettings>(`/api/phone/pair`, { method: "POST" }),
  unpairPhone: () => request<PhoneSettings>(`/api/phone/unpair`, { method: "POST" }),
  testPhone: () => request<PhoneSettings>(`/api/phone/test`, { method: "POST" }),
  /** What bots do on their own, what they ask the owner first, and what they never do (owner_rules.py). */
  ownerRules: () => request<OwnerRules>(`/api/rules`),
  /** The owner's edits on a waiting email card, kept as they type (what they then tell the Chief uses them). */
  keepEmailEdits: (messageId: number, index: number, edits: EmailEdits) =>
    request<{ ok: boolean }>(`/api/chief/messages/${messageId}/cards/${index}/edits`, { method: "POST", body: JSON.stringify({ edits }) }),
  chiefCard: (messageId: number, index: number, go: boolean, choice?: "designed" | "ready" | "now" | "send", project?: string, edits?: EmailEdits) =>
    request<ChiefMessage>(`/api/chief/messages/${messageId}/cards/${index}`, {
      method: "POST",
      body: JSON.stringify({ go, choice, project, edits }),
    }),
  /** A sent tell_lead card: the lead's thread and tasks on that request. */
  chiefLeadWork: (messageId: number, index: number) =>
    request<LeadWork | Record<string, never>>(`/api/chief/messages/${messageId}/cards/${index}/work`),
  chiefHanded: (messageId: number, index: number, ok: boolean, problem = "") =>
    request<ChiefMessage>(`/api/chief/messages/${messageId}/cards/${index}/handed`, {
      method: "POST",
      body: JSON.stringify({ ok, problem }),
    }),
  clearChief: () => request<ChiefChat>("/api/chief/messages", { method: "DELETE" }),
  getChiefSettings: () => request<ChiefSettings>("/api/chief/settings"),
  /** The setup page after signing in (AI sign-in, GitHub, channels): shown once, until finished or skipped. */
  getSetup: () => request<{ done: boolean }>("/api/setup"),
  setSetup: (done: boolean) => request<{ done: boolean }>("/api/setup", { method: "PUT", body: JSON.stringify({ done }) }),
  /** The owner's saved bots (kept in this browser), by name and job, so the lead can suggest adding one. */
  saveLibraryBots: (bots: { id: string; name: string; does: string; images: boolean }[]) =>
    request<{ saved: number }>("/api/library/bots", { method: "PUT", body: JSON.stringify({ bots }) }),
  saveChiefSettings: (change: Partial<Omit<ChiefSettings, "compacted">>) =>
    request<ChiefSettings>("/api/chief/settings", { method: "PUT", body: JSON.stringify(change) }),
  /** Ends the answer the Chief is writing (and its tools): the Stop button. */
  stopChief: () => request<{ stopped: boolean }>("/api/chief/stop", { method: "POST" }),
  compactChief: () => request<{ compacted: boolean; note: string }>("/api/chief/compact", { method: "POST" }),
  getChiefNotes: () => request<{ notes: { id: number; text: string }[] }>("/api/chief/notes"),
  forgetChiefNote: (id: number) => request<{ notes: { id: number; text: string }[] }>(`/api/chief/notes/${id}`, { method: "DELETE" }),
  /** Move a bot off its account, with every bot of the project on that same account (the lead too, when the bot follows it). */
  switchBotAccount: (id: string, bot: string, to: string) =>
    request<BotAccounts & { moved: string[] }>(`/api/projects/${id}/bot-accounts/switch`, {
      method: "POST",
      body: JSON.stringify({ bot, to }),
    }),
  enhanceInstructions: (id: string, body: { name: string; does: string; brief: string; bot: string }) =>
    request<{ instructions: string }>(`/api/projects/${id}/enhance-instructions`, {
      method: "POST",
      body: JSON.stringify(body),
    }),
  getAllKeys: () => request<SharedKeys>("/api/keys"),
  addSharedKey: (key: { name: string; purpose: string; secret: boolean; value: string; projects: string[] }) =>
    request<SharedKeys>("/api/keys", { method: "POST", body: JSON.stringify(key) }),
  setSharedKey: (name: string, value: string, projects?: string[]) =>
    request<SharedKeys>(`/api/keys/${encodeURIComponent(name)}`, {
      method: "PUT",
      body: JSON.stringify({ value, projects: projects ?? null }),
    }),
  removeSharedKey: (name: string, project?: string) =>
    request<SharedKeys>(
      `/api/keys/${encodeURIComponent(name)}${project ? `?project=${encodeURIComponent(project)}` : ""}`,
      { method: "DELETE" },
    ),
  getFlowchart: (id: string) =>
    request<FlowchartInfo>(`/api/projects/${id}/scope/flowchart`),
  generateFlowchart: (id: string) =>
    request<FlowchartInfo>(`/api/projects/${id}/scope/flowchart`, {
      method: "POST",
    }),
  eventsUrl: (runId: string) => `${API_URL}/api/runs/${runId}/events`,
  /** An image or PDF a running bot opened (its live view). */
  runFileUrl: (runId: string, path: string) => `${API_URL}/api/runs/${runId}/file/${path.split("/").map(encodeURIComponent).join("/")}`,
};

/** The Design Strategist's plan (docs/03-design/blueprint.json): what the design follows, approved before styles. */
export interface DesignPlan {
  status: "draft" | "approved";
  approved_at?: string;
  summary: string;
  candidates: { part: string; products: string[]; why: string }[];
  main_screen: { path: string; description: string };
  navigation: {
    type: string;
    items: string[];
    mobile: string;
    follows?: string;
  };
  pages: {
    path: string;
    name: string;
    kind: string;
    follows: string;
    source: string;
    layout: string;
    changes?: string;
  }[];
  joins: string[];
  decisions: { topic: string; chosen: string; source: string; why: string }[];
  not_taken?: string[];
}

export interface DesignPlanInfo {
  plan: DesignPlan | null;
  /** True while the plan must be approved before any style is drawn. */
  needed: boolean;
  /** Products like this website, from the project's own research. */
  candidates: {
    product: string;
    url?: string;
    for: string;
    patterns: string[];
    vs_guide: string;
    note: string;
  }[];
  /** The library guides used, with the products each was researched from. */
  guides: Record<string, string[]>;
}
