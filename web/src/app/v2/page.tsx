import { redirect } from "next/navigation";

/** The project screen moved to the start page: old /v2 links land there. (/v2/<project> goes to /<project>.) */
export default function V2Home() {
  redirect("/");
}
