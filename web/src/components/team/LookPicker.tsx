"use client";

import { Eyedropper } from "@phosphor-icons/react";
import { useEffect, useRef, useState } from "react";
import { AGENT_COLORS } from "./agents";
import { CHARACTERS, OrbFace } from "./Orb";
import { useT } from "@/lib/i18n";

/**
 * Any colour, past the team's set: a rainbow swatch that opens the system colour picker. It shows
 * the colour live while the owner drags, and hands it on once they settle (the picker's "change"),
 * so a bot that saves its look saves once, not on every drag step.
 */
export function AnyColour({ color, size, ring, onColor }: { color: string; size: number; ring: number; onColor: (color: string) => void }) {
  const t = useT();
  const input = useRef<HTMLInputElement>(null);
  const [live, setLive] = useState<string | null>(null);
  const custom = !(AGENT_COLORS as readonly string[]).includes(color.toLowerCase());
  const shown = live ?? (custom ? color : null);
  useEffect(() => {
    const el = input.current;
    if (!el) return;
    const settle = () => {
      setLive(null);
      onColor(el.value);
    };
    el.addEventListener("change", settle);
    return () => el.removeEventListener("change", settle);
  }, [onColor]);
  return (
    <label
      title={t("Pick any colour")}
      className="relative grid shrink-0 cursor-pointer place-items-center rounded-full transition-transform duration-150 focus-within:outline-2 focus-within:outline-offset-2 focus-within:outline-primary hover:scale-110 active:scale-95"
      style={{
        width: size,
        height: size,
        background: shown ?? "conic-gradient(#ef4444, #f59e0b, #eab308, #22c55e, #06b6d4, #3b82f6, #8b5cf6, #ec4899, #ef4444)",
        boxShadow: shown ? `0 0 0 2px var(--color-surface), 0 0 0 ${ring}px ${shown}` : undefined,
      }}
    >
      <Eyedropper weight="bold" size={Math.round(size * 0.5)} className="text-white drop-shadow-[0_1px_1px_rgba(0,0,0,0.35)]" aria-hidden />
      <input
        ref={input}
        type="color"
        value={shown ?? "#5b6cff"}
        onChange={(e) => setLive(e.target.value)}
        aria-label={t("Pick any colour")}
        className="absolute inset-0 size-full cursor-pointer opacity-0"
      />
    </label>
  );
}

/**
 * A bot's colour and character, from the team's set. The characters sit in an even grid of equal
 * tiles, each drawn in the bot's colour; the chosen colour and character are outlined in it.
 */
export default function LookPicker({
  color,
  character,
  onColor,
  onCharacter,
}: {
  color: string;
  /** Unset: Fuzz. */
  character?: string;
  onColor: (color: string) => void;
  onCharacter: (character: string) => void;
}) {
  const t = useT();
  const current = character ?? "fuzz";
  return (
    <div className="space-y-3.5">
      <Row label={t("Colour")} pad="pt-[3px]">
        <div className="flex flex-wrap gap-2" role="radiogroup" aria-label={t("Colour")}>
          {AGENT_COLORS.map((c) => {
            const on = color === c;
            return (
              <button
                key={c}
                type="button"
                role="radio"
                onClick={() => onColor(c)}
                aria-label={t("Colour {c}", { c })}
                aria-checked={on}
                className="size-6 rounded-full transition-transform duration-150 hover:scale-110 active:scale-95"
                style={{ background: c, boxShadow: on ? `0 0 0 2px var(--color-surface), 0 0 0 3.5px ${c}` : undefined }}
              />
            );
          })}
          <AnyColour color={color} size={24} ring={3.5} onColor={onColor} />
        </div>
      </Row>
      <Row label={t("Character")} pad="pt-2">
        <div className="grid grid-cols-5 gap-1.5" role="radiogroup" aria-label={t("Character")}>
          {CHARACTERS.map((c) => {
            const on = current === c.id;
            return (
              <button
                key={c.id}
                type="button"
                role="radio"
                onClick={() => onCharacter(c.id)}
                aria-checked={on}
                className={`flex flex-col items-center gap-1 rounded-lg border px-1 pb-1.5 pt-2 transition-[background-color,border-color] duration-150 active:scale-95 ${
                  on ? "" : "border-line hover:bg-surface-2"
                }`}
                style={on ? { borderColor: color, background: `${color}12`, boxShadow: `0 0 0 1px ${color}` } : undefined}
              >
                <OrbFace color={color} character={c.id} state="idle" size={30} />
                <span className="text-[10.5px] font-medium" style={on ? { color } : undefined}>
                  {t(c.name)}
                </span>
              </button>
            );
          })}
        </div>
      </Row>
    </div>
  );
}

function Row({ label, pad, children }: { label: string; pad: string; children: React.ReactNode }) {
  return (
    <div className="grid grid-cols-[4.5rem_minmax(0,1fr)] items-start gap-3">
      <span className={`${pad} text-xs font-medium text-muted-foreground`}>{label}</span>
      {children}
    </div>
  );
}
