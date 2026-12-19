import type { Brand } from "@/components/ui/brands";
import type { Connector, ConnectorDetails } from "@/lib/api";

export type Category = "Google" | "Work" | "Developer" | "Data" | "Payments" | "Design";
export const CATEGORIES: Category[] = ["Google", "Work", "Developer", "Data", "Payments", "Design"];

/** A well-known service, to connect in one click. Any other MCP server works the same way. */
export interface CatalogItem {
  brand: Brand;
  name: string;
  does: string;
  category: Category;
  transport: Connector["transport"];
  url?: string;
  command?: string;
  /** The key names its token travels in. */
  keys?: string[];
  /** Signs in on the service's own page instead of a token (OAuth). */
  signin?: boolean;
  /** A folder on this computer the command works in (added to its end), and what to call it. Asked for when connecting. */
  folder?: string;
  /** One of Google's own servers: signs in with the owner's Google app, whose Cloud project needs these services switched on. */
  google?: { services: string[] };
  /** How to ask for each key when it isn't a token (a label, an example, and whether to hide what's typed). */
  fields?: Record<string, { label: string; placeholder: string; hidden?: boolean }>;
  /** KakaoTalk: with Stackee's own Kakao app set, it connects with a sign-in alone (its keys are optional). */
  kakao?: boolean;
  /** Not offered any more (KakaoTalk does more): a connection made from it still works and shows as before. */
  retired?: boolean;
  /** A line on where its keys come from. */
  help?: string;
}

/** The command a folder-taking service runs, with the folder picked (quoted, so spaces are fine). */
export const withFolder = (command: string, folder: string) => `${command} "${folder.trim().replace(/"/g, "")}"`;

/** Google's own MCP server for a product (developers.google.com/workspace/guides/configure-mcp-servers). */
const google = (brand: Brand, name: string, does: string, host: string, api?: string): CatalogItem => ({
  brand,
  name,
  does,
  category: "Google",
  transport: "http",
  url: `https://${host}.googleapis.com/mcp/v1`,
  signin: true,
  google: { services: [...(api ? [`${api}.googleapis.com`] : []), `${host}.googleapis.com`] },
});

export const CATALOG: CatalogItem[] = [
  google("gmail", "Gmail", "Read, search, draft and send your mail", "gmailmcp", "gmail"),
  google("googledrive", "Google Drive", "Find, read and upload files", "drivemcp", "drive"),
  google("googlecalendar", "Google Calendar", "Events, free times and invitations", "calendarmcp", "calendar-json"),
  google("googledocs", "Google Docs", "Read and write documents", "docsmcp", "docs"),
  google("googlesheets", "Google Sheets", "Read and fill in spreadsheets", "sheetsmcp", "sheets"),
  google("googleslides", "Google Slides", "Read and edit presentations", "slidesmcp", "slides"),
  google("googletasks", "Google Tasks", "Your to-do lists", "tasksmcp"),
  { brand: "github", name: "GitHub", does: "Issues, pull requests and code", category: "Developer", transport: "http", url: "https://api.githubcopilot.com/mcp/", keys: ["GITHUB_TOKEN"] },
  { brand: "vercel", name: "Vercel", does: "Projects, deployments and logs", category: "Developer", transport: "http", url: "https://mcp.vercel.com", signin: true },
  { brand: "sentry", name: "Sentry", does: "Errors and slow pages", category: "Developer", transport: "http", url: "https://mcp.sentry.dev/mcp", signin: true },
  { brand: "playwright", name: "Playwright", does: "A browser it drives on this computer", category: "Developer", transport: "stdio", command: "npx @playwright/mcp@latest --headless --isolated" },
  { brand: "gitlab", name: "GitLab", does: "Issues, merge requests and pipelines", category: "Developer", transport: "http", url: "https://gitlab.com/api/v4/mcp", signin: true },
  { brand: "cloudflare", name: "Cloudflare", does: "Workers, DNS and your Cloudflare account", category: "Developer", transport: "http", url: "https://mcp.cloudflare.com/mcp", signin: true },
  { brand: "context7", name: "Context7", does: "Up-to-date docs for code libraries", category: "Developer", transport: "http", url: "https://mcp.context7.com/mcp" },
  { brand: "huggingface", name: "Hugging Face", does: "Models, datasets and Spaces", category: "Developer", transport: "http", url: "https://huggingface.co/mcp" },
  { brand: "supabase", name: "Supabase", does: "Tables, queries and projects", category: "Data", transport: "http", url: "https://mcp.supabase.com/mcp", keys: ["SUPABASE_ACCESS_TOKEN"] },
  { brand: "neon", name: "Neon", does: "Postgres databases and branches", category: "Data", transport: "http", url: "https://mcp.neon.tech/mcp", keys: ["NEON_API_KEY"] },
  { brand: "notion", name: "Notion", does: "Pages, docs and databases", category: "Work", transport: "http", url: "https://mcp.notion.com/mcp", signin: true },
  { brand: "slack", name: "Slack", does: "Channels, messages and threads", category: "Work", transport: "http", url: "https://mcp.slack.com/mcp" },
  // Stackee's own small server for the Bot API (backend/app/telegram_mcp.py): nothing to download.
  { brand: "telegram", name: "Telegram", does: "Messages from your own Telegram bot", category: "Work", transport: "stdio", command: "stackee-telegram", keys: ["TELEGRAM_BOT_TOKEN"] },
  // Stackee's own KakaoTalk server (backend/app/kakao_mcp.py) with the owner's Kakao app: messages to
  // friends too, which PlayMCP can't send. Nothing to download.
  {
    brand: "kakao",
    name: "KakaoTalk",
    does: "KakaoTalk messages to you and to your friends",
    category: "Work",
    transport: "stdio",
    command: "stackee-kakao",
    keys: ["KAKAO_REST_API_KEY", "KAKAO_CLIENT_SECRET"],
    signin: true,
    kakao: true,
    fields: {
      KAKAO_REST_API_KEY: { label: "REST API key", placeholder: "Kakao Developers: App, Platform key, REST API key" },
      KAKAO_CLIENT_SECRET: { label: "Client secret", placeholder: "Same page: Client secret", hidden: true },
    },
    help: "Make an app at developers.kakao.com. On its REST API key page (App, Platform key), add the Redirect URI http://localhost:8001/api/services/signin/callback. Switch on Kakao Login, and its consent items for messages, friends list and nickname. Messages carry text and a link, not files.",
  },
  { brand: "kakao", name: "Kakao (PlayMCP)", does: "KakaoTalk messages to yourself, and Kakao's other tools", category: "Work", transport: "http", url: "https://playmcp.kakao.com/mcp", signin: true, retired: true },
  // Stackee's own small mail server (backend/app/email_mcp.py), any mailbox over IMAP and SMTP: nothing to download.
  {
    brand: "email",
    name: "Email",
    does: "Any mailbox: read, search, draft and send mail",
    category: "Work",
    transport: "stdio",
    command: "stackee-email",
    keys: ["EMAIL_ADDRESS", "EMAIL_PASSWORD"],
    fields: {
      EMAIL_ADDRESS: { label: "Email address", placeholder: "you@naver.com" },
      EMAIL_PASSWORD: { label: "App password", placeholder: "The app password your mail service made", hidden: true },
    },
    help: "Works with Gmail, Naver, Daum, Kakao, Yahoo, iCloud and most company mail. Use an app password made for Stackee (in your mail service's security settings), not your usual password, and switch IMAP on there.",
  },
  { brand: "atlassian", name: "Atlassian", does: "Jira issues and Confluence pages", category: "Work", transport: "http", url: "https://mcp.atlassian.com/v1/mcp", signin: true },
  { brand: "intercom", name: "Intercom", does: "Customer conversations and contacts", category: "Work", transport: "http", url: "https://mcp.intercom.com/mcp", signin: true },
  { brand: "resend", name: "Resend", does: "Send emails, and manage contacts and domains", category: "Work", transport: "http", url: "https://mcp.resend.com/mcp", signin: true },
  // No official Obsidian server: MCPVault (MIT) reads and writes the vault's files; Obsidian needn't be open.
  { brand: "obsidian", name: "Obsidian", does: "Notes in your Obsidian vault", category: "Work", transport: "stdio", command: "npx -y @bitbonsai/mcpvault@latest", folder: "Your Obsidian vault" },
  { brand: "linear", name: "Linear", does: "Issues, projects and cycles", category: "Work", transport: "http", url: "https://mcp.linear.app/mcp", signin: true },
  { brand: "stripe", name: "Stripe", does: "Payments, customers and products", category: "Payments", transport: "http", url: "https://mcp.stripe.com", keys: ["STRIPE_SECRET_KEY"] },
  { brand: "figma", name: "Figma", does: "Designs, from the Figma desktop app", category: "Design", transport: "http", url: "http://127.0.0.1:3845/mcp" },
];

export const TRANSPORT: Record<Connector["transport"], string> = { http: "HTTP", sse: "SSE", stdio: "Local" };

const same = (a: string | undefined, b: string | undefined) => (a ?? "").trim() === (b ?? "").trim();

/** The catalog entry a connector was made from (by its logo, or the same address or command). */
export function catalogFor(c: Pick<Connector, "brand" | "transport" | "url" | "command">): CatalogItem | undefined {
  // Its address first: two entries can share a brand (KakaoTalk and Kakao's PlayMCP).
  return CATALOG.find((i) => i.transport === c.transport && same(i.url, c.url) && same(i.command, c.command)) ?? CATALOG.find((i) => i.brand === c.brand);
}

/** A value that is a token itself, not the name of the key that holds one. */
export const looksLikeSecret = (text: string) =>
  /(ghp_|gho_|github_pat_|sk-|sk_live|sk_test|rk_live|xox[abp]-|eyJ)|[A-Za-z0-9_-]{32,}/.test(text);

export const keyList = (text: string) =>
  [...new Set(text.split(/[\s,]+/).map((k) => k.replace(/[^A-Za-z0-9_]/g, "").toUpperCase()).filter(Boolean))];

/**
 * Reads an MCP config as providers publish it ({"mcpServers": {...}}, VS Code's {"servers": {...}},
 * one named server, or a bare server). Token values in env or headers are dropped: only their names
 * are kept, as the keys the connector needs (set on the Connections page).
 */
export function parseMcpConfig(text: string): { servers: ConnectorDetails[]; dropped: number; error?: string } {
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch {
    return { servers: [], dropped: 0, error: "That isn't valid JSON. Paste the config exactly as the service's docs show it." };
  }
  if (!data || typeof data !== "object") return { servers: [], dropped: 0, error: "Paste a JSON object." };
  const root = data as Record<string, unknown>;
  const looksLikeServer = (v: unknown) => Boolean(v && typeof v === "object" && ("command" in v || "url" in v || "serverUrl" in v));
  const entries: [string, Record<string, unknown>][] = looksLikeServer(root)
    ? [["MCP server", root]]
    : (Object.entries((root.mcpServers ?? root.servers ?? root) as Record<string, unknown>).filter(([, v]) => looksLikeServer(v)) as [
        string,
        Record<string, unknown>,
      ][]);
  if (!entries.length) return { servers: [], dropped: 0, error: "No servers found. A server needs a \"command\" or a \"url\"." };

  let dropped = 0;
  const quote = (a: string) => (/\s/.test(a) ? `"${a}"` : a);
  const servers = entries.map(([name, s]) => {
    const env = (s.env ?? {}) as Record<string, unknown>;
    const headers = (s.headers ?? {}) as Record<string, unknown>;
    const keys = new Set<string>();
    for (const [k, v] of Object.entries(env)) {
      keys.add(k.replace(/[^A-Za-z0-9_]/g, "").toUpperCase());
      if (typeof v === "string" && v && !/^\$\{?[A-Z0-9_]+\}?$/i.test(v)) dropped++;
    }
    for (const [h, v] of Object.entries(headers)) {
      const named = typeof v === "string" ? v.match(/\$\{?([A-Z0-9_]+)\}?/i) : null;
      keys.add(named ? named[1].toUpperCase() : `${name}_${h}`.replace(/[^A-Za-z0-9_]/g, "_").toUpperCase());
      if (!named) dropped++;
    }
    const url = (s.url ?? s.serverUrl) as string | undefined;
    const kind = String(s.type ?? s.transport ?? "").toLowerCase();
    const details: ConnectorDetails = url
      ? { name: name.slice(0, 60), transport: kind === "sse" ? "sse" : "http", url }
      : {
          name: name.slice(0, 60),
          transport: "stdio",
          command: [String(s.command ?? ""), ...((s.args as unknown[]) ?? []).map((a) => quote(String(a)))].join(" ").trim(),
        };
    const named = [...keys].filter(Boolean).filter((k) => /^[A-Z][A-Z0-9_]{1,63}$/.test(k));
    if (named.length) details.keys = named.slice(0, 8);
    return details;
  });
  return { servers, dropped };
}
