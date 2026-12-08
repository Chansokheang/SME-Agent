"use client";

import { List } from "@phosphor-icons/react";
import { useT } from "@/lib/i18n";

/** On a phone, at the top left of a chat: a round floating button that opens the list of chats and teams. */
export default function MenuButton({ onClick }: { onClick: () => void }) {
  const t = useT();
  return (
    <button
      type="button"
      onClick={onClick}
      aria-label={t("Your chats and teams")}
      className="grid size-10 shrink-0 place-items-center rounded-full border border-line bg-surface text-ink shadow-[0_6px_18px_-10px_rgba(15,23,42,0.45)] transition active:scale-95 md:hidden"
    >
      <List size={19} weight="bold" />
    </button>
  );
}
