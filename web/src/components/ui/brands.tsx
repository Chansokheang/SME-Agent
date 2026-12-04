import {
  GithubLogo,
  MaskHappy,
  NotionLogo,
  SlackLogo,
  StripeLogo,
} from "@phosphor-icons/react";

/* Small, flat marks of the services people connect, so each is recognisable at a glance. */

export function VercelMark({ size = 18 }: { size?: number }) {
  return (
    <svg
      viewBox="0 0 24 24"
      width={size}
      height={size}
      fill="currentColor"
      aria-hidden
    >
      <path d="M12 2.5 23 21.5H1z" />
    </svg>
  );
}

export function SupabaseMark({ size = 18 }: { size?: number }) {
  return (
    <svg viewBox="0 0 24 24" width={size} height={size} aria-hidden>
      <path
        fill="#3ECF8E"
        d="M11.9 1.036c-.015-.986-1.26-1.41-1.874-.637L.764 12.05C-.33 13.427.65 15.455 2.409 15.455h9.579l.113 7.51c.014.985 1.259 1.408 1.873.636l9.262-11.653c1.093-1.375.113-3.403-1.645-3.403h-9.642z"
      />
    </svg>
  );
}

export function NeonMark({ size = 18 }: { size?: number }) {
  return (
    <svg viewBox="0 0 24 24" width={size} height={size} aria-hidden>
      <rect x="2" y="2" width="20" height="20" rx="5" fill="#00E599" />
      <path d="M7.5 17V7h1.6l5.4 6.9V7h1.9v10h-1.5L9.4 10v7z" fill="#0b1a14" />
    </svg>
  );
}

export function FigmaMark({ size = 18 }: { size?: number }) {
  return (
    <svg viewBox="0 0 38 57" width={(size * 38) / 57} height={size} aria-hidden>
      <path
        fill="#1ABCFE"
        d="M19 28.5a9.5 9.5 0 1 1 19 0 9.5 9.5 0 0 1-19 0z"
      />
      <path
        fill="#0ACF83"
        d="M0 47.5A9.5 9.5 0 0 1 9.5 38H19v9.5a9.5 9.5 0 1 1-19 0z"
      />
      <path fill="#FF7262" d="M19 0v19h9.5a9.5 9.5 0 1 0 0-19H19z" />
      <path
        fill="#F24E1E"
        d="M0 9.5A9.5 9.5 0 0 0 9.5 19H19V0H9.5A9.5 9.5 0 0 0 0 9.5z"
      />
      <path
        fill="#A259FF"
        d="M0 28.5A9.5 9.5 0 0 0 9.5 38H19V19H9.5A9.5 9.5 0 0 0 0 28.5z"
      />
    </svg>
  );
}

function LinearMark({ size = 18 }: { size?: number }) {
  return (
    <svg viewBox="0 0 24 24" width={size} height={size} fill="#fff" aria-hidden>
      <path d="M2.886 4.18A11.982 11.982 0 0 1 11.99 0C18.624 0 24 5.376 24 12.009c0 3.64-1.62 6.903-4.18 9.105L2.887 4.18ZM1.817 5.626l16.556 16.556c-.524.33-1.075.62-1.65.866L.951 7.277c.247-.575.537-1.126.866-1.65ZM.322 9.163l14.515 14.515c-.71.172-1.443.282-2.195.322L0 11.358a12 12 0 0 1 .322-2.195Zm-.17 4.862 9.823 9.824a12.02 12.02 0 0 1-9.824-9.824Z" />
    </svg>
  );
}

function SentryMark({ size = 18 }: { size?: number }) {
  return (
    <svg viewBox="0 0 24 24" width={size} height={size} fill="#fff" aria-hidden>
      <path d="M13.91 2.505c-.873-1.448-2.972-1.448-3.844 0L6.904 7.92a15.478 15.478 0 0 1 8.53 12.811h-2.221A13.301 13.301 0 0 0 5.784 9.814l-2.926 5.06a7.65 7.65 0 0 1 4.435 5.848H2.194a.365.365 0 0 1-.298-.534l1.413-2.402a5.16 5.16 0 0 0-1.614-.913L.296 19.275a2.182 2.182 0 0 0 .812 2.999 2.24 2.24 0 0 0 1.086.288h6.983a9.322 9.322 0 0 0-3.845-8.318l1.11-1.922a11.47 11.47 0 0 1 4.95 10.24h5.915a17.242 17.242 0 0 0-7.885-15.28l2.244-3.845a.37.37 0 0 1 .504-.13c.255.14 9.75 16.708 9.928 16.9a.365.365 0 0 1-.327.543h-2.287c.029.612.029 1.223 0 1.831h2.297a2.206 2.206 0 0 0 1.922-3.31z" />
    </svg>
  );
}

export type Brand =
  | "github"
  | "vercel"
  | "supabase"
  | "neon"
  | "notion"
  | "linear"
  | "stripe"
  | "sentry"
  | "figma"
  | "playwright"
  | "slack";

/** A service's logo on its own colour, as a square tile. */
export function BrandTile({
  brand,
  size = 40,
}: {
  brand: Brand;
  size?: number;
}) {
  const icon = Math.round(size * 0.55);
  const tiles: Record<
    Brand,
    { bg: string; fg?: string; border?: boolean; mark: React.ReactNode }
  > = {
    github: {
      bg: "#181717",
      fg: "#fff",
      mark: <GithubLogo size={icon} weight="fill" />,
    },
    vercel: {
      bg: "#000",
      fg: "#fff",
      mark: <VercelMark size={Math.round(icon * 0.8)} />,
    },
    supabase: { bg: "#1c1c1c", mark: <SupabaseMark size={icon} /> },
    neon: { bg: "#1c1c1c", mark: <NeonMark size={icon} /> },
    notion: {
      bg: "#fff",
      fg: "#000",
      border: true,
      mark: <NotionLogo size={icon} weight="fill" />,
    },
    linear: { bg: "#5E6AD2", mark: <LinearMark size={icon} /> },
    stripe: {
      bg: "#635BFF",
      fg: "#fff",
      mark: <StripeLogo size={icon} weight="bold" />,
    },
    sentry: { bg: "#362D59", mark: <SentryMark size={icon} /> },
    figma: { bg: "#fff", border: true, mark: <FigmaMark size={icon} /> },
    playwright: {
      bg: "#2EAD33",
      fg: "#fff",
      mark: <MaskHappy size={icon} weight="fill" />,
    },
    slack: {
      bg: "#4A154B",
      fg: "#fff",
      mark: <SlackLogo size={icon} weight="fill" />,
    },
  };
  const t = tiles[brand];
  return (
    <span
      className="grid shrink-0 place-items-center"
      style={{
        width: size,
        height: size,
        borderRadius: Math.round(size * 0.28),
        background: t.bg,
        color: t.fg,
        boxShadow: t.border ? "inset 0 0 0 1px var(--color-line)" : undefined,
      }}
    >
      {t.mark}
    </span>
  );
}
