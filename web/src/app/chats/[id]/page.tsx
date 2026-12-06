"use client";

import { useParams, useRouter } from "next/navigation";
import { useEffect } from "react";

/** One project's chat: the chat-first screen (/v2) is the only one now, with the map and the details panel. */
export default function ChatPage() {
  const { id } = useParams<{ id: string }>();
  const router = useRouter();
  useEffect(() => {
    router.replace(`/v2/${id}`);
  }, [id, router]);
  return <div className="h-[100dvh] bg-sidebar" aria-label="Opening the chat" />;
}
