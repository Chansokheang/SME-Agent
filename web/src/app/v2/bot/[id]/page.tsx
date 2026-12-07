"use client";

import Link from "next/link";
import { useParams } from "next/navigation";
import { useEffect, useState } from "react";
import LogoLoader from "@/components/LogoLoader";
import TeamBoard from "@/components/team/TeamBoard";
import { loadLibrary } from "@/components/team/library";
import { openSolo } from "@/components/v2/bots";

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
    openSolo(id, loadLibrary())
      .then((r) => live && setProject(r.project_id))
      .catch((e: Error) => live && setError(e.message));
    return () => {
      live = false;
    };
  }, [id]);

  if (error)
    return (
      <div className="grid min-h-[100dvh] place-items-center bg-sidebar px-4 text-center">
        <div>
          <p className="text-sm text-danger">{error}</p>
          <Link href="/" className="mt-3 inline-block text-sm text-primary hover:underline">
            Back to your teams
          </Link>
        </div>
      </div>
    );
  if (!project)
    return (
      <div className="grid min-h-[100dvh] place-items-center bg-sidebar">
        <LogoLoader label="Opening the bot" />
      </div>
    );
  return <TeamBoard key={project} projectId={project} v2 solo={id} />;
}
