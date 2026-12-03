"use client";

import { useEffect, useState } from "react";
import AccountRows from "@/components/deploy/AccountRows";
import { api, type DbConnection, type GitHubInfo, type VercelInfo } from "@/lib/api";

/** The accounts Ship Bot puts the website online with: the same connections as the Deploy step. */
export default function BotConnectors({ projectId, projectName }: { projectId: string; projectName: string }) {
  const [github, setGitHub] = useState<GitHubInfo | null>(null);
  const [vercel, setVercel] = useState<VercelInfo | null>(null);
  const [database, setDatabase] = useState<DbConnection | null>(null);
  const [needsDatabase, setNeedsDatabase] = useState(false);
  const [going, setGoing] = useState(false);
  const [ready, setReady] = useState(false);

  useEffect(() => {
    Promise.allSettled([
      api.getGitHub(projectId).then(setGitHub),
      api.getVercel(projectId).then(setVercel),
      api.getConnection(projectId).then(setDatabase),
      api.getDeploy(projectId).then((a) => {
        setNeedsDatabase(a.has_database);
        setGoing(a.deployment.status === "running");
      }),
    ]).then(() => setReady(true));
  }, [projectId]);

  if (!ready) return <div className="h-40 animate-pulse rounded-3xl bg-surface-2" />;
  return (
    <AccountRows
      projectId={projectId}
      github={github}
      database={database}
      vercel={vercel}
      needsDatabase={needsDatabase || Boolean(database)}
      suggestedName={projectName
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, "-")
        .replace(/^-|-$/g, "")}
      locked={going}
      onGitHubChange={setGitHub}
      onDatabaseChange={setDatabase}
      onVercelChange={setVercel}
    />
  );
}
