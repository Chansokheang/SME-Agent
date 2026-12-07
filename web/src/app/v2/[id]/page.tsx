import { redirect } from "next/navigation";

/** Projects moved to /<project>: old /v2/<project> links land there. */
export default async function ProjectV2Page({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  redirect(`/${id}`);
}
