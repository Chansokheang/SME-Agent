"use client";

import { AnimatePresence, motion, MotionConfig, useReducedMotion } from "motion/react";

/*
 * How things move in the app: springs with no bounce for what people touch (switches, panels,
 * tabs), short fades for what appears, and the still end state under "reduce motion".
 */
export const SPRING = { type: "spring", bounce: 0, duration: 0.3 } as const;
export const QUICK = { type: "spring", bounce: 0, duration: 0.22 } as const;

/** Respects the visitor's "reduce motion" setting for every motion component inside. */
export function Motion({ children }: { children: React.ReactNode }) {
  return <MotionConfig reducedMotion="user">{children}</MotionConfig>;
}

/** An on/off switch: the knob springs across, the track fades colour, the whole thing gives on press. */
export function Toggle({
  on,
  label,
  onClick,
  color,
  disabled = false,
  size = "sm",
}: {
  on: boolean;
  label: string;
  onClick: () => void;
  /** The track's colour when on (default: the accent). */
  color?: string;
  disabled?: boolean;
  size?: "sm" | "md";
}) {
  const reduce = useReducedMotion();
  const [w, h, knob] = size === "md" ? [40, 24, 20] : [32, 20, 16];
  return (
    <motion.button
      type="button"
      role="switch"
      aria-checked={on}
      aria-label={label}
      onClick={onClick}
      disabled={disabled}
      whileTap={disabled ? undefined : { scale: 0.92 }}
      transition={QUICK}
      className="relative shrink-0 rounded-full transition-colors duration-200 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary disabled:cursor-not-allowed disabled:opacity-40"
      style={{ width: w, height: h, background: on ? (color ?? "var(--color-primary)") : "var(--color-line-strong)" }}
    >
      <motion.span
        className="absolute top-0.5 left-0.5 rounded-full bg-white shadow-[0_1px_2px_rgba(0,0,0,0.25)]"
        style={{ width: knob, height: knob }}
        initial={false}
        animate={{ x: on ? w - knob - 4 : 0 }}
        transition={reduce ? { duration: 0 } : SPRING}
      />
    </motion.button>
  );
}

/** Content that opens and closes: its height springs, it fades, and it can turn back mid-way. */
export function Collapse({ open, children, className }: { open: boolean; children: React.ReactNode; className?: string }) {
  return (
    <AnimatePresence initial={false}>
      {open && (
        <motion.div
          key="collapse"
          initial={{ height: 0, opacity: 0 }}
          animate={{ height: "auto", opacity: 1 }}
          exit={{ height: 0, opacity: 0 }}
          transition={SPRING}
          style={{ overflow: "hidden" }}
        >
          <div className={className}>{children}</div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}

/** One of several panels in the same place: the old one fades out as the new one rises in. */
export function Swap({ id, children, className }: { id: string; children: React.ReactNode; className?: string }) {
  return (
    <AnimatePresence mode="wait" initial={false}>
      <motion.div
        key={id}
        className={className}
        initial={{ opacity: 0, y: 4 }}
        animate={{ opacity: 1, y: 0 }}
        exit={{ opacity: 0, y: -2 }}
        transition={QUICK}
      >
        {children}
      </motion.div>
    </AnimatePresence>
  );
}

/** Tabs with a highlight that slides to the chosen one. */
export function SlidingTabs<T extends string>({
  tabs,
  value,
  onChange,
  group,
  label,
}: {
  tabs: readonly (readonly [T, string])[];
  value: T;
  onChange: (id: T) => void;
  /** Unique per set of tabs on a page. */
  group: string;
  label: string;
}) {
  return (
    <div className="flex gap-0.5 rounded-md bg-surface-2 p-0.5" role="tablist" aria-label={label}>
      {tabs.map(([id, text]) => (
        <button
          key={id}
          type="button"
          role="tab"
          aria-selected={value === id}
          onClick={() => onChange(id)}
          className={`relative h-7 rounded px-2.5 text-[11.5px] font-medium transition-colors duration-150 ${value === id ? "text-ink" : "text-muted-foreground hover:text-ink"}`}
        >
          {value === id && (
            <motion.span layoutId={`tab-${group}`} transition={SPRING} className="absolute inset-0 rounded bg-surface shadow-sm" />
          )}
          <span className="relative">{text}</span>
        </button>
      ))}
    </div>
  );
}
