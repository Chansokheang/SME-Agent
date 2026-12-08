"use client";

import { useId } from "react";
import { useT } from "@/lib/i18n";

/**
 * Loading with the Stackee mark: the three bricks slide into the tile one after another and stack
 * up, hold for a moment, then lift away and the stack builds again. Same shapes and colours as
 * Logo.tsx. With reduced motion the mark stands still.
 */
export default function LogoLoader({
  size = 56,
  label,
  once = false,
  className = "",
}: {
  size?: number;
  /** Build the stack once and keep it (a greeting, e.g. on the sign-in page), instead of looping. */
  once?: boolean;
  /** Shown under the mark, and read out by screen readers ("Loading" when left out). */
  label?: string;
  className?: string;
}) {
  const t = useT();
  const clip = `logo-loader-${useId().replace(/:/g, "")}`;
  return (
    <div role={once ? undefined : "status"} className={`flex flex-col items-center gap-3 ${className}`}>
      <svg
        width={size}
        height={size}
        viewBox="0 0 64 64"
        aria-hidden="true"
        className={once ? "logo-loader logo-loader-once" : "logo-loader"}
        xmlns="http://www.w3.org/2000/svg"
      >
        <defs>
          <clipPath id={clip}>
            <rect x="4" y="4" width="56" height="56" rx="14" />
          </clipPath>
        </defs>
        <rect className="logo-loader-tile" x="4" y="4" width="56" height="56" rx="14" fill="#171717" />
        <g clipPath={`url(#${clip})`}>
          <rect className="logo-loader-brick" x="22" y="14" width="28" height="10" rx="5" fill="#FFFFFF" style={{ ["--from" as string]: "40px" }} />
          <rect className="logo-loader-brick" x="14" y="27" width="28" height="10" rx="5" fill="#A1A1A1" style={{ ["--from" as string]: "-40px", animationDelay: "140ms" }} />
          <rect className="logo-loader-brick" x="22" y="40" width="28" height="10" rx="5" fill="#FFFFFF" style={{ ["--from" as string]: "40px", animationDelay: "280ms" }} />
        </g>
      </svg>
      {label ? (
        <p className="text-[12px] text-muted-foreground">{label}</p>
      ) : once ? null : (
        <span className="sr-only">{t("Loading")}</span>
      )}
    </div>
  );
}
