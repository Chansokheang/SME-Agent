"use client";

import { ArrowsOut, Database } from "@phosphor-icons/react";
import { useEffect, useState } from "react";
import ErdDiagram from "@/components/database/ErdDiagram";
import { api, type DatabaseSchema } from "@/lib/api";

/**
 * The Data architect's design in the team chat, so the owner checks it before approving: the schema
 * canvas, its lists and how they link (drag a table; hover one to see what it links to). The full
 * design, with each list's details, opens in the Data architect's work.
 */
export default function DatabaseCard({ projectId, refresh, onOpen }: { projectId: string; refresh?: unknown; onOpen?: () => void }) {
  const [schema, setSchema] = useState<DatabaseSchema | null>(null);

  useEffect(() => {
    let live = true;
    api
      .getDatabase(projectId)
      .then((a) => live && setSchema(a?.data && a.data.mode !== "none" && a.data.tables.length ? a.data : null))
      .catch(() => live && setSchema(null));
    return () => {
      live = false;
    };
  }, [projectId, refresh]);

  if (!schema) return null;
  const n = schema.tables.length;
  const links = schema.relations.length;
  return (
    <div className="mt-2.5 overflow-hidden rounded-xl border border-line bg-surface">
      <div className="flex items-center gap-2 border-b border-line px-3 py-2">
        <Database size={14} weight="bold" className="shrink-0 text-muted-foreground" />
        <p className="min-w-0 flex-1 truncate text-[12px] font-semibold text-ink">
          Database design{" "}
          <span className="font-normal text-muted-foreground">
            {n} table{n === 1 ? "" : "s"}, {links} link{links === 1 ? "" : "s"}
          </span>
        </p>
        {onOpen && (
          <button
            type="button"
            onClick={onOpen}
            className="inline-flex h-7 shrink-0 items-center gap-1 rounded-md px-2 text-[11.5px] font-medium text-muted-foreground transition hover:bg-surface-2 hover:text-ink"
          >
            <ArrowsOut size={12} weight="bold" /> Full size
          </button>
        )}
      </div>
      <div className="h-[380px]">
        <ErdDiagram schema={schema} embedded />
      </div>
    </div>
  );
}
