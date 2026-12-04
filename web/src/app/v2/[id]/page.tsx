"use client";

import { useParams } from "next/navigation";
import TeamBoard from "@/components/team/TeamBoard";

/** The chat-first project screen (preview): the same project as /projects/<id>, laid out differently. */
export default function ProjectV2Page() {
  const { id } = useParams<{ id: string }>();
  return <TeamBoard key={id} projectId={id} v2 />;
}
