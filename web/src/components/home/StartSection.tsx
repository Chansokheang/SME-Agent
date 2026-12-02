"use client";

import { ArrowRight, SquaresFour } from "@phosphor-icons/react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { api } from "@/lib/api";
import FolderField, { useProjectFolder } from "@/components/dashboard/FolderField";

export default function StartSection() {
  const router = useRouter();
  const [name, setName] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);
  const [count, setCount] = useState<number | null>(null);
  const folder = useProjectFolder(name);

  useEffect(() => {
    api.listProjects().then((list) => setCount(list.length)).catch(() => setCount(null));
  }, []);

  async function create(event: React.FormEvent) {
    event.preventDefault();
    if (!name.trim()) return;
    setCreating(true);
    setError(null);
    try {
      // Only a name: the project's team of agents is shaped afterwards, on its page.
      const project = await api.createProject(name.trim(), "website", "unsure", folder.folder);
      router.push(`/projects/${project.id}`);
    } catch (e) {
      setError((e as Error).message);
      setCreating(false);
    }
  }

  return (
    <section id="start" className="scroll-mt-24 px-4 py-32 md:px-6 md:py-48">
      <div className="relative isolate mx-auto max-w-[1400px] overflow-hidden rounded-[2.5rem] bg-[#0e2a57] px-6 py-20 text-white md:px-16 md:py-28">
        <div className="absolute -right-24 -top-24 -z-10 size-[520px] rounded-full bg-accent/60 blur-[140px]" />
        <div className="absolute -bottom-40 left-10 -z-10 size-[420px] rounded-full bg-sky-400/30 blur-[140px]" />

        <h2 className="max-w-5xl font-display text-[clamp(2.75rem,6vw,6rem)] font-extrabold leading-[0.98] tracking-tight">
          Start with your business name
        </h2>
        <p className="mt-6 max-w-xl text-lg text-white/75">
          Gagesite puts a team of bots on it. Add, customize or detach bots to fit what you are making.
        </p>

        <form onSubmit={create} className="mt-12 max-w-2xl">
          <label htmlFor="project-name" className="block text-sm font-medium text-white/85">
            Business or project name
          </label>
          <div className="mt-2 flex flex-col gap-3 sm:flex-row">
            <input
              id="project-name"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="e.g. Bean There Café"
              className="min-w-0 flex-1 rounded-full border border-white/25 bg-white/10 px-6 py-4 text-white outline-none backdrop-blur transition placeholder:text-white/55 focus:border-white/70 focus:bg-white/15"
            />
            <button
              disabled={creating || !name.trim()}
              className="group inline-flex items-center justify-center gap-2 whitespace-nowrap rounded-full bg-white px-7 py-4 font-semibold text-[#0e2a57] transition hover:bg-accent-soft active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-60"
            >
              {creating ? "Creating..." : "Start a project"}
              <ArrowRight size={18} weight="bold" className="transition group-hover:translate-x-0.5" />
            </button>
          </div>
          <div className="mt-5">
            <FolderField state={folder} tone="dark" />
          </div>
          {error && <p className="mt-4 rounded-2xl bg-white/10 px-4 py-3 text-sm text-white">{error}</p>}
        </form>

        <Link
          href="/projects"
          className="group mt-10 inline-flex items-center gap-2 rounded-full border border-white/25 px-5 py-2.5 text-sm font-medium text-white/90 transition hover:border-white/60 hover:bg-white/10"
        >
          <SquaresFour size={16} weight="duotone" />
          {count ? `Open your projects (${count})` : "Open your projects"}
          <ArrowRight size={14} weight="bold" className="transition group-hover:translate-x-0.5" />
        </Link>
      </div>
    </section>
  );
}
