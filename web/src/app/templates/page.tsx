import { redirect } from "next/navigation";

/** The old templates page: ready-made teams are picked when starting a team, on the start page. */
export default function Templates() {
  redirect("/");
}
