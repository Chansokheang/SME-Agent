import { redirect } from "next/navigation";

/** The old bots page: Bots is a section of the start page now. */
export default function BotsPage() {
  redirect("/?view=bots");
}
