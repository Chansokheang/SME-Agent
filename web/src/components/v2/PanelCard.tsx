"use client";

import { useT } from "@/lib/i18n";

/** The right panel's head, as a bot card: a band of its colour, its face big over the band, its name and
 *  what it does; under it, pill tabs (Details, Settings) when it has more than one view. */
export default function PanelCard<T extends string>({
  color,
  face,
  name,
  does,
  close,
  tabs,
  tab,
  onTab,
}: {
  color: string;
  /** Its face, about 74px: it sits in a white ring. */
  face: React.ReactNode;
  name: string;
  does: string;
  /** The panel's close button, put on the band. */
  close: React.ReactNode;
  tabs?: readonly { id: T; label: string; disabled?: boolean }[];
  tab?: T;
  onTab?: (tab: T) => void;
}) {
  const tt = useT(); // `T` and `t` are taken
  return (
    <div className="relative shrink-0 border-b border-line">
      <div className="relative h-[104px] overflow-hidden" style={{ background: `linear-gradient(150deg, ${color}38, ${color}0d 75%)` }}>
        <div
          aria-hidden
          className="absolute inset-0 [mask-image:linear-gradient(to_bottom,black,transparent_90%)]"
          style={{ backgroundImage: `radial-gradient(${color}40 1px, transparent 1.3px)`, backgroundSize: "11px 11px" }}
        />
        <span
          aria-hidden
          className="absolute -right-1 bottom-1 max-w-[90%] select-none truncate text-[60px] font-bold leading-none tracking-tighter"
          style={{ color: `${color}22` }}
        >
          {name.split(/\s+/)[0]}
        </span>
      </div>
      <div className="absolute right-2 top-2 rounded-lg bg-surface/80 backdrop-blur-sm">{close}</div>
      <div className={`-mt-11 flex flex-col items-center px-6 text-center ${tabs ? "pb-3" : "pb-5"}`}>
        <span className="grid size-[88px] place-items-center rounded-full bg-surface shadow-[0_8px_20px_-10px_rgba(15,23,42,0.4)]">{face}</span>
        <h2 className="mt-2.5 max-w-full truncate text-[17px] font-semibold tracking-tight text-ink">{name}</h2>
        <p className="mt-0.5 line-clamp-2 max-w-[36ch] text-[12.5px] leading-snug text-muted-foreground">{does || tt("No description yet")}</p>
        {tabs && (
          <div role="tablist" aria-label={name} className="mt-3.5 flex items-center gap-1">
            {tabs.map((t) => {
              const on = tab === t.id;
              return (
                <button
                  key={t.id}
                  type="button"
                  role="tab"
                  aria-selected={on}
                  disabled={t.disabled}
                  onClick={() => onTab?.(t.id)}
                  className={`h-8 rounded-full px-4 text-[13px] font-medium transition disabled:opacity-40 ${
                    on ? "bg-surface-2 text-ink" : "text-muted-foreground hover:text-ink"
                  }`}
                >
                  {t.label}
                </button>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
