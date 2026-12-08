"use client";

import { useT } from "@/lib/i18n";

/**
 * The last safety net: the whole app (its layout included) failed to show. Kept free of the app's
 * styles and components, since those may be what broke.
 */
export default function GlobalError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  const t = useT();
  return (
    <html lang="en">
      <body style={{ margin: 0, fontFamily: "system-ui, sans-serif", background: "#fafafa", color: "#171717" }}>
        <main style={{ minHeight: "100vh", display: "grid", placeItems: "center", padding: 16 }}>
          <div style={{ maxWidth: 440, textAlign: "center" }}>
            {/* The Stackee mark (Logo.tsx), inline: the app's components may be what broke. */}
            <svg width="44" height="44" viewBox="0 0 64 64" aria-hidden="true" style={{ display: "block", margin: "0 auto 14px" }}>
              <rect x="4" y="4" width="56" height="56" rx="14" fill="#171717" />
              <rect x="22" y="14" width="28" height="10" rx="5" fill="#FFFFFF" />
              <rect x="14" y="27" width="28" height="10" rx="5" fill="#A1A1A1" />
              <rect x="22" y="40" width="28" height="10" rx="5" fill="#FFFFFF" />
            </svg>
            <h1 style={{ fontSize: 15.5, margin: 0 }}>{t("Stackee ran into a problem")}</h1>
            <p style={{ fontSize: 12, color: "#6b6b6b", lineHeight: 1.5 }}>
              {t("Your teams and their files are safe. Reload to carry on.")}
              {error.digest ? ` (ref ${error.digest})` : ""}
            </p>
            <button
              type="button"
              onClick={reset}
              style={{ marginTop: 8, height: 34, padding: "0 14px", borderRadius: 8, border: 0, background: "#171717", color: "#fff", fontWeight: 600, cursor: "pointer" }}
            >
              {t("Try again")}
            </button>
          </div>
        </main>
      </body>
    </html>
  );
}
