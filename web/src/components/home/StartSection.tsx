"use client";

import { ArrowRight, SquaresFour } from "@phosphor-icons/react";
import Link from "next/link";
import { useEffect, useState } from "react";
import { api } from "@/lib/api";

/** The landing page's closing call to action. Projects are started in the dashboard, not here. */
export default function StartSection() {
  const [count, setCount] = useState<number | null>(null);

  useEffect(() => {
    api.listProjects().then((list) => setCount(list.length)).catch(() => setCount(null));
  }, []);

  return (
    <section id="start" className="scroll-mt-24 px-4 py-32 md:px-6 md:py-48">
      <div className="relative isolate mx-auto max-w-[1400px] overflow-hidden rounded-[2.5rem] bg-[#0e2a57] px-6 py-20 text-white md:px-16 md:py-28">
        <div className="absolute -right-24 -top-24 -z-10 size-[520px] rounded-full bg-accent/60 blur-[140px]" />
        <div className="absolute -bottom-40 left-10 -z-10 size-[420px] rounded-full bg-sky-400/30 blur-[140px]" />

        <h2 className="max-w-5xl font-display text-[clamp(2.75rem,6vw,6rem)] font-extrabold leading-[0.98] tracking-tight">
          Start with your business name
        </h2>
        <p className="mt-6 max-w-xl text-lg text-white/75">
          Open your dashboard, name the project and pick its folder. Gagesite puts a team of bots on it, and you add,
          customize or detach bots to fit what you are making.
        </p>

        <div className="mt-12 flex flex-col gap-3 sm:flex-row">
          <Link
            href="/projects?new=1"
            className="group inline-flex items-center justify-center gap-2 whitespace-nowrap rounded-full bg-white px-7 py-4 font-semibold text-[#0e2a57] transition hover:bg-accent-soft active:scale-[0.98]"
          >
            Start a project
            <ArrowRight size={18} weight="bold" className="transition group-hover:translate-x-0.5" />
          </Link>
          <Link
            href="/projects"
            className="inline-flex items-center justify-center gap-2 whitespace-nowrap rounded-full border border-white/25 px-7 py-4 font-medium text-white/90 transition hover:border-white/60 hover:bg-white/10"
          >
            <SquaresFour size={18} weight="duotone" />
            {count ? `Open your projects (${count})` : "Open your projects"}
          </Link>
        </div>
      </div>
    </section>
  );
}
