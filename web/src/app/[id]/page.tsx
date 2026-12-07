"use client";

import { useParams } from "next/navigation";
import TeamBoard from "@/components/team/TeamBoard";

/** A project: the chat-first screen at /<project>. (The app's own pages, like /projects or /bots, come first.) */
export default function ProjectPage() {
  const { id } = useParams<{ id: string }>();
  return <TeamBoard key={id} projectId={id} v2 />;
}
