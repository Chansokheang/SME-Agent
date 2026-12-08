import { redirect } from "next/navigation";

/**
 * The /v3 Studio preview is retired: old /v3 links land on the start page. (/v3/<project> goes to /<project>.)
 * Its screen is still in components/v3/ProjectV3.tsx, behind TeamBoard's v3 prop, if it's ever wanted back.
 */
export default function V3Home() {
  redirect("/");
}
