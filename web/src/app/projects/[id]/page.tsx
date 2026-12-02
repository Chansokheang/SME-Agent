"use client";

import { useParams } from "next/navigation";
import TeamBoard from "@/components/team/TeamBoard";

/** A project's home: its stages as a team of agents. Each stage still has its own page. */
export default function ProjectHome() {
  const { id } = useParams<{ id: string }>();
  return <TeamBoard projectId={id} />;
}
