import { redirect } from "next/navigation";

/** The /v3 Studio preview is retired: old /v3/<project> links land on the project at /<project>. */
export default async function ProjectV3Page({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  redirect(`/${id}`);
}
