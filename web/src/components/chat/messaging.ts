/**
 * The chats' messaging-app look, shared by the Chief's chat, a team's chat and a bot's chat: your
 * messages on the right in a dark bubble, the others' on the left in a light one, messages in a row
 * from one side grouped (one avatar, at the group's foot), and a time between messages far apart.
 */

import { tr } from "@/lib/i18n";

/** Messages further apart than this start a new group, with the time between them. */
export const GROUP_GAP = 20 * 60_000;

/** Your message's bubble (add `rounded-tr-[6px]` when it follows another of yours). */
export const MINE =
  "max-w-[75%] whitespace-pre-wrap break-words rounded-[20px] rounded-br-[6px] bg-ink px-3.5 py-2 text-[13.5px] leading-relaxed text-white";

/** Another's bubble (add `rounded-tl-[6px]` when it follows another of theirs). */
export const THEIRS = "w-fit max-w-full rounded-[20px] rounded-bl-[6px] px-3.5 py-2 text-[13.5px] leading-relaxed";

/** When a message was sent (the server's times are UTC, some without a zone). */
export function sentAt(iso: string): number {
  const t = Date.parse(/[zZ]|[+-]\d\d:?\d\d$/.test(iso) ? iso : `${iso}Z`);
  return Number.isNaN(t) ? 0 : t;
}

/** The time on a message's hover. */
export function clock(at: number): string {
  return new Date(at).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
}

/** "3:20 PM", "Yesterday 3:20 PM", "Mon 3:20 PM" (this week) or "Dec 1, 3:20 PM": between groups. */
export function chatTime(at: number): string {
  const d = new Date(at);
  const time = clock(at);
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const days = Math.floor((today.getTime() - new Date(d).setHours(0, 0, 0, 0)) / 86_400_000);
  if (days <= 0) return time;
  if (days === 1) return tr("Yesterday {time}", { time });
  if (days < 7) return `${d.toLocaleDateString([], { weekday: "short" })} ${time}`;
  return `${d.toLocaleDateString([], { month: "short", day: "numeric", ...(days > 300 ? { year: "numeric" } : {}) })}, ${time}`;
}
