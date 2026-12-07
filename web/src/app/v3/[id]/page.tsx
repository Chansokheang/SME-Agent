"use client";

import { useParams } from "next/navigation";
import TeamBoard from "@/components/team/TeamBoard";

/** The Studio screen (preview): the same project as /v2/<id>, with projects as folders and every bot a chat. */
export default function ProjectV3Page() {
  const { id } = useParams<{ id: string }>();
  return <TeamBoard key={id} projectId={id} v3 />;
}
