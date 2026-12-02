"use client";

/**
 * The last safety net: the whole app (its layout included) failed to show. Kept free of the app's
 * styles and components, since those may be what broke.
 */
export default function GlobalError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  return (
    <html lang="en">
      <body style={{ margin: 0, fontFamily: "system-ui, sans-serif", background: "#f5f8fc", color: "#0e1b2c" }}>
        <main style={{ minHeight: "100vh", display: "grid", placeItems: "center", padding: 16 }}>
          <div style={{ maxWidth: 440, textAlign: "center" }}>
            <h1 style={{ fontSize: 18, margin: 0 }}>Gagesite ran into a problem</h1>
            <p style={{ fontSize: 14, color: "#5b6b80", lineHeight: 1.5 }}>
              Your projects and their files are safe. Reload to carry on.
              {error.digest ? ` (ref ${error.digest})` : ""}
            </p>
            <button
              type="button"
              onClick={reset}
              style={{ marginTop: 8, height: 34, padding: "0 14px", borderRadius: 8, border: 0, background: "#2266d4", color: "#fff", fontWeight: 600, cursor: "pointer" }}
            >
              Try again
            </button>
          </div>
        </main>
      </body>
    </html>
  );
}
