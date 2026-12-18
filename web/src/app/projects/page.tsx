import { redirect } from "next/navigation";

/** The old teams list: the start page (the Chief and every team in its sidebar) took its place. */
export default function ProjectsPage() {
  redirect("/");
}
