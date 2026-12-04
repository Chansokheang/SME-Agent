"use client";

import Link from "next/link";
import { useParams } from "next/navigation";
import { useEffect, useState } from "react";
import TeamBoard from "@/components/team/TeamBoard";
import { loadLibrary } from "@/components/team/library";
import { findSoloBot } from "@/components/v2/bots";
import { api } from "@/lib/api";

/** One request per bot, however often the page asks (React runs effects twice in development). */
const opening = new Map<string, Promise<{ project_id: string; bot: string }>>();

/**
 * A bot run on its own, without a project (a saved bot, or a copy of one made in a project): it
 * gets a workspace of its own (made the first time), so its chat and files are separate from its
 * copies in projects.
 */
export default function SoloBotPage() {
  const { id } = useParams<{ id: string }>();
  const [project, setProject] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let live = true;
    setProject(null);
    setError(null);
    if (!opening.has(id))
      opening.set(
        id,
        findSoloBot(id, loadLibrary()).then((bot) => {
          if (!bot) throw new Error("That bot isn't in your Bots or projects any more.");
          return api.openSoloBot({
            bot_id: bot.id,
            name: bot.name,
            does: bot.does,
            color: bot.color,
            icon: bot.icon,
            notes: bot.notes,
            tools: bot.tools,
            skills: bot.skills,
          });
        }),
      );
    opening
      .get(id)!
      .then((r) => live && setProject(r.project_id))
      .catch((e: Error) => {
        opening.delete(id);
        if (live) setError(e.message);
      });
    return () => {
      live = false;
    };
  }, [id]);

  if (error)
    return (
      <div className="grid min-h-[100dvh] place-items-center bg-sidebar px-4 text-center">
        <div>
          <p className="text-sm text-danger">{error}</p>
          <Link href="/v2" className="mt-3 inline-block text-sm text-primary hover:underline">
            Back to your projects
          </Link>
        </div>
      </div>
    );
  if (!project) return <div className="min-h-[100dvh] animate-pulse bg-sidebar" aria-label="Opening the bot" />;
  return <TeamBoard key={project} projectId={project} v2 solo={id} />;
}
