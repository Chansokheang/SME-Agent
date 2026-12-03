"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import AppShell from "@/components/shell/AppShell";
import { api } from "@/lib/api";

/** The Chats page opens the latest lead chat; with no projects, it says where to start. */
export default function ChatsPage() {
  const router = useRouter();
  const [empty, setEmpty] = useState(false);
  useEffect(() => {
    api
      .leadChats()
      .then((list) => (list.length ? router.replace(`/chats/${list[0].id}`) : setEmpty(true)))
      .catch(() => setEmpty(true));
  }, [router]);
  return (
    <AppShell>
      <div className="grid flex-1 place-items-center px-6 py-24 text-center">
        {empty ? (
          <div>
            <h1 className="text-base font-semibold">No chats yet</h1>
            <p className="mt-1 text-sm text-muted">Start a project, and its lead chat shows up here.</p>
          </div>
        ) : (
          <div className="h-5 w-40 animate-pulse rounded bg-surface-2" aria-label="Opening your latest chat" />
        )}
      </div>
    </AppShell>
  );
}
