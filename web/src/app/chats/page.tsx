import { redirect } from "next/navigation";

/** The old chats list: every chat (the Chief's, each team's) is in the start page's sidebar now. */
export default function ChatsPage() {
  redirect("/");
}
