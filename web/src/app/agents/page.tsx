import { redirect } from "next/navigation";

/** The agent library is now Bots. */
export default function AgentsPage() {
  redirect("/?view=bots");
}
