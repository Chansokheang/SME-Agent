export { cn } from "cn"

/** How tall a chat's message box may grow: 30% of the window, between 96 and 260px, so a long message
 * scrolls inside the box instead of covering the chat on a short screen. */
export const composerMax = () =>
  Math.max(96, Math.min(260, Math.round((typeof window === "undefined" ? 860 : window.innerHeight) * 0.3)))

