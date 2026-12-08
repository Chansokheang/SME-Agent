"use client";

import { ArrowClockwise, ArrowLeft, Check, Copy } from "@phosphor-icons/react";
import gsap from "gsap";
import { useGSAP } from "@gsap/react";
import Link from "next/link";
import { useRef, useState } from "react";
import Logo from "@/components/Logo";
import { useT } from "@/lib/i18n";

gsap.registerPlugin(useGSAP);

type Variant = "error" | "missing";

const COPY: Record<Variant, { title: [string, string]; body: string; sign: string }> = {
  error: {
    title: ["This page tripped", "over something."],
    body: "Your teams, chats and files are safe: nothing was lost. Try again, and if it keeps happening, the details below help us find it.",
    sign: "Back soon",
  },
  missing: {
    title: ["There's nothing", "on this shelf."],
    body: "The link may be old, or the team it pointed to was removed. Everything else is where you left it.",
    sign: "Not here",
  },
};

/**
 * The page shown when something breaks or isn't there: the Stackee mark drawn large, with its
 * middle brick knocked out (an error) or missing (nothing here), a plain-words headline and a way
 * back. Motion is a short entrance and the brick falling, and stops for anyone who asked for
 * reduced motion.
 */
export default function ErrorScene({
  variant,
  onRetry,
  detail,
}: {
  variant: Variant;
  onRetry?: () => void;
  /** The technical message, kept folded away for support. */
  detail?: string;
}) {
  const t = useT();
  const root = useRef<HTMLElement>(null);
  const copy = COPY[variant];

  useGSAP(
    () => {
      const mm = gsap.matchMedia();
      mm.add("(prefers-reduced-motion: no-preference)", () => {
        const tl = gsap.timeline({ defaults: { ease: "expo.out" } });
        tl.from("[data-scene]", { scale: 0.8, opacity: 0, duration: 1.3 })
          .from("[data-line]", { yPercent: 110, duration: 1.1, stagger: 0.09 }, 0.15)
          .from("[data-fade]", { y: 14, opacity: 0, duration: 0.9, stagger: 0.07 }, 0.45)
          .from("[data-brick]", { y: -36, opacity: 0, duration: 0.9, stagger: 0.12 }, 0.3)
          // The middle brick drops out of its slot and lands below the mark.
          .from("[data-fall]", { x: -94, y: -205, rotation: -8, svgOrigin: "275 352", duration: 1.5, ease: "bounce.out" }, 0.9);
        gsap.to("[data-float]", { y: -10, duration: 3.2, ease: "sine.inOut", yoyo: true, repeat: -1 });
        gsap.to("[data-slot]", { opacity: 0.35, duration: 1.4, ease: "sine.inOut", yoyo: true, repeat: -1 });
      });
      return () => mm.revert();
    },
    { scope: root },
  );

  return (
    <main ref={root} className="relative isolate min-h-[100dvh] w-full max-w-full overflow-hidden bg-canvas">
      {/* Ambient light: two soft washes and a fine dot grid. */}
      <div aria-hidden className="pointer-events-none absolute -left-40 -top-40 -z-10 size-[620px] rounded-full bg-[#171717]/[0.07] blur-[120px]" />
      <div aria-hidden className="pointer-events-none absolute -bottom-48 right-[-10%] -z-10 size-[560px] rounded-full bg-[#a1a1a1]/15 blur-[130px]" />
      <div
        aria-hidden
        className="pointer-events-none absolute inset-0 -z-10 opacity-[0.5] [background-image:radial-gradient(rgba(14,27,44,0.09)_1px,transparent_1px)] [background-size:22px_22px] [mask-image:radial-gradient(ellipse_at_center,black_30%,transparent_75%)]"
      />

      <header className="mx-auto flex w-full max-w-6xl items-center px-6 pt-7 md:px-10">
        <Link href="/" className="inline-flex items-center gap-2.5 rounded-full border border-line/80 bg-surface/70 py-1.5 pl-1.5 pr-4 backdrop-blur transition hover:border-line-strong">
          <Logo size={26} />
          <span className="font-display text-[13px] font-bold tracking-tight">Stackee</span>
        </Link>
      </header>

      <section className="mx-auto grid w-full max-w-6xl items-center gap-14 px-6 pb-20 pt-14 md:grid-cols-[minmax(0,1.1fr)_minmax(0,0.9fr)] md:gap-10 md:px-10 md:pt-24">
        <div>
          <h1 className="max-w-[15ch] font-display text-[clamp(2.4rem,4.6vw,4rem)] font-bold leading-[1.02] tracking-[-0.035em] text-ink">
            {copy.title.map((line) => (
              <span key={line} className="block overflow-hidden pb-[0.06em]">
                <span data-line className="block">
                  {t(line)}
                </span>
              </span>
            ))}
          </h1>
          <p data-fade className="mt-6 max-w-[46ch] text-[13px] leading-relaxed text-muted-foreground md:text-base">
            {t(copy.body)}
          </p>

          <div data-fade className="mt-9 flex flex-wrap items-center gap-3">
            {onRetry && (
              <button
                type="button"
                onClick={onRetry}
                className="group inline-flex h-12 items-center gap-2 rounded-full bg-ink pl-5 pr-6 text-sm font-semibold text-white shadow-[0_14px_30px_-14px_rgba(14,27,44,0.6)] transition hover:bg-ink/90 active:scale-[0.98]"
              >
                <ArrowClockwise size={16} weight="bold" className="transition-transform duration-500 group-hover:rotate-180" />
                {t("Try again")}
              </button>
            )}
            <Link
              href="/projects"
              className={`group inline-flex h-12 items-center gap-2 rounded-full pl-5 pr-6 text-sm font-semibold transition active:scale-[0.98] ${
                onRetry
                  ? "border border-line-strong bg-surface text-ink hover:border-ink/30"
                  : "bg-ink text-white shadow-[0_14px_30px_-14px_rgba(14,27,44,0.6)] hover:bg-ink/90"
              }`}
            >
              <ArrowLeft size={16} weight="bold" className="transition-transform duration-300 group-hover:-translate-x-0.5" />
              {t("Back to your teams")}
            </Link>
          </div>

          {detail && <Details text={detail} />}
        </div>

        <div data-scene className="mx-auto w-full max-w-[420px]">
          <div data-float>
            <StackMark variant={variant} sign={t(copy.sign)} />
          </div>
        </div>
      </section>
    </main>
  );
}

/** The technical message, folded away, with a copy button for sending it on. */
function Details({ text }: { text: string }) {
  const t = useT();
  const [copied, setCopied] = useState(false);
  return (
    <details data-fade className="group mt-10 max-w-[52ch] rounded-2xl border border-line bg-surface/70 backdrop-blur open:shadow-[0_18px_40px_-28px_rgba(14,27,44,0.4)]">
      <summary className="flex cursor-pointer list-none items-center justify-between gap-3 px-4 py-3 text-[11.5px] font-medium text-muted-foreground transition hover:text-ink">
        {t("Details for support")}
        <span className="text-faint transition-transform duration-300 group-open:rotate-90">›</span>
      </summary>
      <div className="flex items-start gap-3 border-t border-line px-4 py-3">
        <code className="min-w-0 flex-1 font-mono text-xs leading-relaxed text-muted-foreground [overflow-wrap:anywhere]">{text}</code>
        <button
          type="button"
          onClick={() => {
            navigator.clipboard?.writeText(text).then(() => {
              setCopied(true);
              window.setTimeout(() => setCopied(false), 1600);
            });
          }}
          className="inline-flex h-7 shrink-0 items-center gap-1.5 rounded-md border border-line bg-surface px-2.5 text-xs font-medium text-ink transition hover:border-line-strong"
        >
          {copied ? <Check size={12} weight="bold" /> : <Copy size={12} />} {copied ? t("Copied") : t("Copy")}
        </button>
      </div>
    </details>
  );
}

/**
 * The Stackee mark (Logo.tsx: three offset bricks on a near-black tile) drawn large. An error: its grey
 * middle brick has fallen out and lies below, the sign's words on it. Nothing here: its slot is empty.
 */
function StackMark({ variant, sign }: { variant: Variant; sign: string }) {
  const t = useT();
  // Logo.tsx's 64-unit mark, scaled: the tile is 300 wide at (50, 10).
  const s = 300 / 56;
  const at = (x: number, y: number) => ({ x: 50 + (x - 4) * s, y: 10 + (y - 4) * s });
  const brick = { width: 28 * s, height: 10 * s, rx: 5 * s };
  const top = at(22, 14);
  const middle = at(14, 27);
  const bottom = at(22, 40);
  return (
    <svg viewBox="0 0 400 400" className="h-auto w-full drop-shadow-[0_40px_50px_rgba(23,23,23,0.22)]" role="img" aria-label={variant === "error" ? t('The Stackee mark with its middle brick fallen out: "{sign}"', { sign }) : t('The Stackee mark with its middle brick missing: "{sign}"', { sign })}>
      <rect x="50" y="10" width="300" height="300" rx={14 * s} fill="#171717" />
      <rect data-brick {...top} {...brick} fill="#ffffff" />
      {/* the middle brick's slot, left empty */}
      <rect
        data-slot={variant === "missing" ? "" : undefined}
        x={middle.x + 3}
        y={middle.y + 3}
        width={brick.width - 6}
        height={brick.height - 6}
        rx={brick.rx - 3}
        fill="none"
        stroke={variant === "missing" ? "#a1a1a1" : "#3a3a3a"}
        strokeWidth="3"
        strokeDasharray={variant === "missing" ? "10 9" : undefined}
      />
      {variant === "missing" && (
        <text x={middle.x + brick.width / 2} y={middle.y + brick.height / 2 + 6} textAnchor="middle" fontFamily="var(--font-geist-sans), system-ui, sans-serif" fontSize="17" fontWeight="700" fill="#a1a1a1">
          {sign}
        </text>
      )}
      <rect data-brick {...bottom} {...brick} fill="#ffffff" />
      {variant === "error" && (
        <>
          <ellipse cx="275" cy="384" rx="78" ry="7" fill="#171717" opacity="0.12" />
          <g data-fall>
            <g transform="rotate(8 275 352)">
              <rect x={275 - brick.width / 2} y={352 - brick.height / 2} {...brick} fill="#a1a1a1" />
              <text x="275" y="358" textAnchor="middle" fontFamily="var(--font-geist-sans), system-ui, sans-serif" fontSize="17" fontWeight="700" fill="#171717">
                {sign}
              </text>
            </g>
          </g>
        </>
      )}
    </svg>
  );
}
