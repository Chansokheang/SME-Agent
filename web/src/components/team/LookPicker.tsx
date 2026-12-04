"use client";

import { AGENT_COLORS, AGENT_ICONS } from "./agents";

/**
 * A bot's colour and icon, from the team's set. The icons sit in an even grid of equal tiles; the
 * chosen colour and icon are outlined in the bot's colour.
 */
export default function LookPicker({
  color,
  icon,
  onColor,
  onIcon,
}: {
  color: string;
  icon: string;
  onColor: (color: string) => void;
  onIcon: (icon: string) => void;
}) {
  return (
    <div className="space-y-3.5">
      <Row label="Colour" pad="pt-[3px]">
        <div className="flex flex-wrap gap-2">
          {AGENT_COLORS.map((c) => {
            const on = color === c;
            return (
              <button
                key={c}
                type="button"
                onClick={() => onColor(c)}
                aria-label={`Colour ${c}`}
                aria-pressed={on}
                className="size-6 rounded-full transition-transform duration-150 hover:scale-110 active:scale-95"
                style={{ background: c, boxShadow: on ? `0 0 0 2px var(--color-surface), 0 0 0 3.5px ${c}` : undefined }}
              />
            );
          })}
        </div>
      </Row>
      <Row label="Icon" pad="pt-2">
        <div className="grid w-fit grid-cols-7 gap-1.5">
          {Object.entries(AGENT_ICONS).map(([id, Mark]) => {
            const on = icon === id;
            return (
              <button
                key={id}
                type="button"
                onClick={() => onIcon(id)}
                aria-label={`Icon ${id}`}
                aria-pressed={on}
                title={id}
                className={`grid size-8 place-items-center rounded-lg transition-[background-color,color,transform] duration-150 active:scale-90 ${
                  on ? "" : "text-muted-foreground hover:bg-surface-2 hover:text-ink"
                }`}
                style={on ? { color, background: `${color}17`, boxShadow: `inset 0 0 0 1.5px ${color}` } : undefined}
              >
                <Mark size={16} weight={on ? "bold" : "regular"} />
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
    <div className="grid grid-cols-[3.5rem_minmax(0,1fr)] items-start gap-3">
      <span className={`${pad} text-xs font-medium text-muted-foreground`}>{label}</span>
      {children}
    </div>
  );
}
