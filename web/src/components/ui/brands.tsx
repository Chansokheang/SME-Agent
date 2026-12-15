import { LOGOS, type LogoBrand } from "./brand-logos";
import { MARKS } from "./brand-marks";

/* The services people connect, each by the official icon from its own website (brand-logos.ts), so each
   is recognisable at a glance. App icons fill their tile; marks sit on white. Vercel's small inline mark
   (from Simple Icons, brand-marks.ts) follows the text colour. */

type MarkProps = { size?: number };

/** A one-colour official mark, in `color` (the brand's own unless a tile needs another). */
function Mark({ brand, size = 18, color }: { brand: keyof typeof MARKS; size?: number; color?: string }) {
  const m = MARKS[brand];
  return (
    <svg viewBox="0 0 24 24" width={size} height={size} fill={color ?? m.hex} role="img" aria-label={m.title}>
      <path d={m.path} />
    </svg>
  );
}

const NAMES: Record<LogoBrand, string> = {
  github: "GitHub",
  vercel: "Vercel",
  supabase: "Supabase",
  neon: "Neon",
  notion: "Notion",
  linear: "Linear",
  sentry: "Sentry",
  figma: "Figma",
  playwright: "Playwright",
  slack: "Slack",
  resend: "Resend",
  obsidian: "Obsidian",
  telegram: "Telegram",
  gmail: "Gmail",
  googledrive: "Google Drive",
  googlecalendar: "Google Calendar",
  googledocs: "Google Docs",
  googlesheets: "Google Sheets",
  googleslides: "Google Slides",
  googletasks: "Google Tasks",
  atlassian: "Atlassian",
  asana: "Asana",
  intercom: "Intercom",
  gitlab: "GitLab",
  cloudflare: "Cloudflare",
  huggingface: "Hugging Face",
  stripe: "Stripe",
  context7: "Context7",
  kakao: "KakaoTalk",
  openai: "OpenAI",
  claude: "Claude",
};

/** A full-colour logo fitted inside a `size` square, centred, keeping its own proportions. */
export function Logo({ brand, size = 18 }: { brand: LogoBrand; size?: number }) {
  return (
    <span
      role="img"
      aria-label={NAMES[brand]}
      className="inline-block shrink-0 bg-contain bg-center bg-no-repeat"
      style={{ width: size, height: size, backgroundImage: `url("${LOGOS[brand].src}")` }}
    />
  );
}

export function VercelMark({ size = 18 }: MarkProps) {
  return <Mark brand="vercel" size={size} color="currentColor" />;
}

export function SupabaseMark({ size = 18 }: MarkProps) {
  return <Logo brand="supabase" size={size} />;
}

export function NeonMark({ size = 18 }: MarkProps) {
  return <Logo brand="neon" size={size} />;
}

export type Brand = LogoBrand | "email";

/** A service's official icon as a square tile: its app icon edge to edge, or its mark on white. */
export function BrandTile({ brand, size = 40 }: { brand: Brand; size?: number }) {
  // The Email connector (any mailbox) wears Gmail's icon, as the owner asked.
  const key: LogoBrand = brand === "email" ? "gmail" : brand;
  const logo = LOGOS[key];
  const t = { bg: "#fff", border: true, mark: <Logo brand={key} size={logo.fill ? size : Math.round(size * 0.58)} /> };
  return (
    <span
      className="grid shrink-0 place-items-center overflow-hidden"
      style={{
        width: size,
        height: size,
        borderRadius: Math.round(size * 0.28),
        background: t.bg,
        // An outline draws over the icon, so white app icons (Notion, Resend) keep their edge too.
        outline: t.border ? "1px solid var(--color-line)" : undefined,
        outlineOffset: t.border ? -1 : undefined,
      }}
    >
      {t.mark}
    </span>
  );
}
