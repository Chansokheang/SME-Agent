"use client";

import { ArrowClockwise, ArrowLeft, Check, Copy } from "@phosphor-icons/react";
import gsap from "gsap";
import { useGSAP } from "@gsap/react";
import Link from "next/link";
import { useRef, useState } from "react";
import Logo from "@/components/Logo";

gsap.registerPlugin(useGSAP);

type Variant = "error" | "missing";

const COPY: Record<Variant, { title: [string, string]; body: string; sign: string }> = {
  error: {
    title: ["This page tripped", "over something."],
    body: "Your projects, chats and files are safe: nothing was lost. Try again, and if it keeps happening, the details below help us find it.",
    sign: "Back soon",
  },
  missing: {
    title: ["There's nothing", "on this shelf."],
    body: "The link may be old, or the project it pointed to was removed. Everything else is where you left it.",
    sign: "Not here",
  },
};

/**
 * The page shown when something breaks or isn't there: the Gagesite shop window with a sign on
 * its door, a plain-words headline and a way back. Motion is a short entrance and a swinging
 * sign, and stops for anyone who asked for reduced motion.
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
          .from("[data-sign]", { rotation: 28, svgOrigin: "200 214", duration: 2.4, ease: "elastic.out(1, 0.25)" }, 0.6);
        gsap.to("[data-float]", { y: -10, duration: 3.2, ease: "sine.inOut", yoyo: true, repeat: -1 });
        gsap.to("[data-awning]", { scaleY: 1.06, duration: 2.6, ease: "sine.inOut", yoyo: true, repeat: -1, svgOrigin: "200 100" });
      });
      return () => mm.revert();
    },
    { scope: root },
  );

  return (
    <main ref={root} className="relative isolate min-h-[100dvh] w-full max-w-full overflow-hidden bg-canvas">
      {/* Ambient light: two soft washes and a fine dot grid. */}
      <div aria-hidden className="pointer-events-none absolute -left-40 -top-40 -z-10 size-[620px] rounded-full bg-[#2266d4]/15 blur-[120px]" />
      <div aria-hidden className="pointer-events-none absolute -bottom-48 right-[-10%] -z-10 size-[560px] rounded-full bg-[#7c5cf0]/12 blur-[130px]" />
      <div
        aria-hidden
        className="pointer-events-none absolute inset-0 -z-10 opacity-[0.5] [background-image:radial-gradient(rgba(14,27,44,0.09)_1px,transparent_1px)] [background-size:22px_22px] [mask-image:radial-gradient(ellipse_at_center,black_30%,transparent_75%)]"
      />

      <header className="mx-auto flex w-full max-w-6xl items-center px-6 pt-7 md:px-10">
        <Link href="/" className="inline-flex items-center gap-2.5 rounded-full border border-line/80 bg-surface/70 py-1.5 pl-1.5 pr-4 backdrop-blur transition hover:border-line-strong">
          <Logo size={26} />
          <span className="font-display text-[15px] font-bold tracking-tight">Gagesite</span>
        </Link>
      </header>

      <section className="mx-auto grid w-full max-w-6xl items-center gap-14 px-6 pb-20 pt-14 md:grid-cols-[minmax(0,1.1fr)_minmax(0,0.9fr)] md:gap-10 md:px-10 md:pt-24">
        <div>
          <h1 className="max-w-[15ch] font-display text-[clamp(2.4rem,4.6vw,4rem)] font-bold leading-[1.02] tracking-[-0.035em] text-ink">
            {copy.title.map((line) => (
              <span key={line} className="block overflow-hidden pb-[0.06em]">
                <span data-line className="block">
                  {line}
                </span>
              </span>
            ))}
          </h1>
          <p data-fade className="mt-6 max-w-[46ch] text-[15px] leading-relaxed text-muted-foreground md:text-base">
            {copy.body}
          </p>

          <div data-fade className="mt-9 flex flex-wrap items-center gap-3">
            {onRetry && (
              <button
                type="button"
                onClick={onRetry}
                className="group inline-flex h-12 items-center gap-2 rounded-full bg-ink pl-5 pr-6 text-sm font-semibold text-white shadow-[0_14px_30px_-14px_rgba(14,27,44,0.6)] transition hover:bg-ink/90 active:scale-[0.98]"
              >
                <ArrowClockwise size={16} weight="bold" className="transition-transform duration-500 group-hover:rotate-180" />
                Try again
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
              Back to your projects
            </Link>
          </div>

          {detail && <Details text={detail} />}
        </div>

        <div data-scene className="mx-auto w-full max-w-[420px]">
          <div data-float>
            <Shopfront sign={copy.sign} />
          </div>
        </div>
      </section>
    </main>
  );
}

/** The technical message, folded away, with a copy button for sending it on. */
function Details({ text }: { text: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <details data-fade className="group mt-10 max-w-[52ch] rounded-2xl border border-line bg-surface/70 backdrop-blur open:shadow-[0_18px_40px_-28px_rgba(14,27,44,0.4)]">
      <summary className="flex cursor-pointer list-none items-center justify-between gap-3 px-4 py-3 text-[13px] font-medium text-muted-foreground transition hover:text-ink">
        Details for support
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
          {copied ? <Check size={12} weight="bold" /> : <Copy size={12} />} {copied ? "Copied" : "Copy"}
        </button>
      </div>
    </details>
  );
}

/** The Gagesite mark drawn large: a shop in a browser window, its door shut behind a hanging sign. */
function Shopfront({ sign }: { sign: string }) {
  return (
    <svg viewBox="0 0 400 380" className="h-auto w-full drop-shadow-[0_40px_50px_rgba(34,102,212,0.22)]" role="img" aria-label={`A shop window with a "${sign}" sign on its door`}>
      <defs>
        <linearGradient id="es-frame" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#3b7fe6" />
          <stop offset="1" stopColor="#1d56b8" />
        </linearGradient>
        <linearGradient id="es-glass" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#f2f7fe" />
          <stop offset="1" stopColor="#dce9fb" />
        </linearGradient>
      </defs>
      {/* window */}
      <rect x="20" y="30" width="360" height="320" rx="44" fill="url(#es-frame)" />
      <circle cx="62" cy="68" r="7" fill="#e5f0fd" opacity="0.9" />
      <circle cx="86" cy="68" r="7" fill="#e5f0fd" opacity="0.7" />
      <circle cx="110" cy="68" r="7" fill="#e5f0fd" opacity="0.5" />
      <rect x="48" y="108" width="304" height="214" rx="22" fill="url(#es-glass)" />
      {/* awning */}
      <g data-awning>
        {[0, 1, 2, 3].map((i) => (
          <path
            key={i}
            d={`M${48 + i * 76} 100 h76 v16 a38 38 0 0 1 -76 0 Z`}
            fill={i % 2 ? "#7fb0f0" : "#ffffff"}
          />
        ))}
      </g>
      {/* door */}
      <path d="M156 322 V236 a44 44 0 0 1 88 0 V322 Z" fill="#2266d4" />
      <path d="M164 322 V238 a36 36 0 0 1 72 0 V322 Z" fill="#1b4fa8" />
      <circle cx="226" cy="284" r="4" fill="#e5f0fd" />
      {/* hanging sign */}
      <g data-sign>
        <path d="M200 214 L176 248 M200 214 L224 248" stroke="#e5f0fd" strokeWidth="2.5" strokeLinecap="round" fill="none" />
        <circle cx="200" cy="214" r="4" fill="#e5f0fd" />
        <rect x="150" y="246" width="100" height="36" rx="9" fill="#ffffff" />
        <rect x="150" y="246" width="100" height="36" rx="9" fill="none" stroke="#f59e0b" strokeWidth="2.5" />
        <text x="200" y="269" textAnchor="middle" fontFamily="var(--font-geist-sans), system-ui, sans-serif" fontSize="14" fontWeight="700" fill="#0e1b2c">
          {sign}
        </text>
      </g>
      {/* little windows either side of the door */}
      <rect x="76" y="160" width="58" height="46" rx="10" fill="#ffffff" opacity="0.85" />
      <rect x="266" y="160" width="58" height="46" rx="10" fill="#ffffff" opacity="0.85" />
      <path d="M86 196 h38 M86 184 h26" stroke="#bcd3f5" strokeWidth="5" strokeLinecap="round" />
      <path d="M276 196 h38 M276 184 h20" stroke="#bcd3f5" strokeWidth="5" strokeLinecap="round" />
    </svg>
  );
}
