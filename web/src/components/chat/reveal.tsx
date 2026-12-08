"use client";

/**
 * How replies come in, shared by the Chief's chat, the lead's chat and every bot's chat: new messages
 * that arrive together come one at a time, as in a messaging app. The sender's typing dots show a
 * moment first, then the message pops up (globals.css `bubble-in`), the parts sent with it a beat after
 * each other. What was there on opening shows at once and stays still.
 */

import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { useReducedMotion } from "motion/react";

/** The least time the typing dots show before a message. */
export const TYPING_MS = 750;

/** What the reveal needs to know about a message. */
export type Revealing = {
  id: string;
  /** When it was sent (ms). */
  at: number;
  /**
   * Sent by the owner (or with the owner, like the lead's task in a bot's chat): never held back, and
   * once it is the newest, whatever is still in line shows with it.
   */
  mine: boolean;
  /** How long it is, for how long it is left to read before the next one. */
  length: number;
  /** It comes with cards or work under it: a longer look before the next one. */
  parts?: boolean;
};

export function useReveal<T>(
  items: T[],
  describe: (item: T) => Revealing,
  /** Shows the next one in line without its typing pause (its words were on screen already). */
  skipTyping = false,
) {
  const [opened] = useState(() => Date.now());
  const [revealed, setRevealed] = useState<Set<string>>(() => new Set());
  const nextAt = useRef(0);
  const told = items.map(describe);
  const held = new Set(told.filter((d) => !d.mine && d.at > opened - 2000 && !revealed.has(d.id)).map((d) => d.id));
  const waiting = items.filter((_, n) => held.has(told[n].id));
  const flush = !!told[told.length - 1]?.mine;
  const visible = held.size ? items.filter((_, n) => !held.has(told[n].id)) : items;
  const waitKey = [...held].join();
  useEffect(() => {
    if (!waiting.length) return;
    const head = describe(waiting[0]);
    const t = setTimeout(
      () => {
        setRevealed((r) => {
          const n = new Set(r);
          for (const i of flush ? waiting : [waiting[0]]) n.add(describe(i).id);
          return n;
        });
        nextAt.current = Date.now() + 650 + Math.min(head.length, 400) * 0.8 + (head.parts ? 600 : 0);
      },
      flush ? 0 : skipTyping ? Math.max(0, nextAt.current - Date.now()) : Math.max(TYPING_MS, nextAt.current - Date.now()),
    );
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- on the next message in line, not on every change
  }, [waitKey, flush]);

  /** Just came in (it pops up), rather than there on opening. */
  const fresh = (item: T) => {
    const d = describe(item);
    return revealed.has(d.id) || (d.mine && d.at > opened);
  };
  return { visible, waiting, flush, typing: waiting.length > 0 && !flush, fresh };
}

/** The pop for a message that just came in: theirs grows from the left, yours from the right. */
export function popClass(fresh: boolean, mine = false): string {
  return fresh ? (mine ? "bubble-in-mine" : "bubble-in") : "";
}

/** A part sent with a fresh message (its cards, its buttons) pops `n` beats after it. */
export function useBeat(fresh: boolean) {
  const reduce = useReducedMotion();
  return (n: number): CSSProperties | undefined =>
    !fresh
      ? undefined
      : reduce
        ? { animation: `appear 160ms ${n * 160}ms both` }
        : { animation: `bubble-in 520ms cubic-bezier(0.2, 0.7, 0.3, 1) ${n * 320}ms both`, transformOrigin: "bottom left" };
}

/** Three bouncing dots, as in a messaging app. */
export function TypingDots() {
  return (
    <span className="flex shrink-0 gap-1" aria-hidden>
      {[0, 1, 2].map((d) => (
        <span
          key={d}
          className="size-1.5 rounded-full bg-muted-foreground/70"
          style={{ animation: "typing-dot 1.2s ease-in-out infinite", animationDelay: `${d * 0.16}s` }}
        />
      ))}
    </span>
  );
}

/** The sender typing the next message in line: their face, and the dots in a bubble. */
export function TypingBubble({ avatar, label, className = "" }: { avatar: ReactNode; label?: string; className?: string }) {
  return (
    <div className={`bubble-in flex items-end gap-2 ${className}`}>
      {avatar}
      <p role="status" className="flex h-9 items-center rounded-[20px] rounded-bl-[6px] bg-surface-2 px-4">
        {label && <span className="sr-only">{label}</span>}
        <TypingDots />
      </p>
    </div>
  );
}
