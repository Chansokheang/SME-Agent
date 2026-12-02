"use client";

import { useParams } from "next/navigation";
import TeamBoard from "@/components/team/TeamBoard";

/** A second look at a project: its stages as a team of agents (preview, next to the stage pages). */
export default function TeamPage() {
  const { id } = useParams<{ id: string }>();
  return <TeamBoard projectId={id} />;
}
