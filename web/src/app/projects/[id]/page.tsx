import { redirect } from "next/navigation";

/** The old team page: a team now opens at /<team>. Its stage pages (/projects/<team>/<stage>) stay, as the
 *  team screen shows them inside it. */
export default async function ProjectHome({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  redirect(`/${encodeURIComponent(id)}`);
}
