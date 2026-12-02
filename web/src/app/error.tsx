"use client";

import { ArrowClockwise, House, WarningCircle } from "@phosphor-icons/react";
import Link from "next/link";
import { useEffect } from "react";
import { btn } from "@/components/ui/table";

/** A part of the page broke: say so plainly and offer a way back, instead of a blank screen. */
export default function PageError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  useEffect(() => {
    console.error(error);
  }, [error]);

  return (
    <main className="grid min-h-[70vh] place-items-center bg-canvas px-4">
      <div className="w-full max-w-[460px] rounded-xl border border-line bg-surface p-6 text-center shadow-[0_24px_64px_-32px_rgba(14,27,44,0.35)]">
        <span className="mx-auto grid size-11 place-items-center rounded-full bg-danger-soft text-danger">
          <WarningCircle size={22} weight="duotone" />
        </span>
        <h1 className="mt-4 text-base font-semibold">This page ran into a problem</h1>
        <p className="mt-1.5 text-[13px] leading-relaxed text-muted">
          Your projects and their files are safe. Try again, or go back to your projects.
        </p>
        {error.message && (
          <p className="mt-4 rounded-md bg-surface-2 px-3 py-2 text-left font-mono text-xs text-muted [overflow-wrap:anywhere]">
            {error.message}
            {error.digest ? ` (ref ${error.digest})` : ""}
          </p>
        )}
        <div className="mt-5 flex justify-center gap-2">
          <button type="button" onClick={reset} className={btn.primary}>
            <ArrowClockwise size={14} weight="bold" /> Try again
          </button>
          <Link href="/projects" className={btn.secondary}>
            <House size={14} /> Your projects
          </Link>
        </div>
      </div>
    </main>
  );
}
