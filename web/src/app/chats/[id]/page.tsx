"use client";

import { useParams } from "next/navigation";
import AppShell from "@/components/shell/AppShell";
import TeamBoard from "@/components/team/TeamBoard";

/** One project's lead chat on its own, like a messenger: the chats are in the sidebar. */
export default function ChatPage() {
  const { id } = useParams<{ id: string }>();
  return (
    <AppShell>
      <TeamBoard key={id} projectId={id} chatOnly />
    </AppShell>
  );
}
