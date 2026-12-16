export { cn } from "cn"

/** How tall a chat's message box may grow: 30% of the window, between 96 and 260px, so a long message
 * scrolls inside the box instead of covering the chat on a short screen. */
export const composerMax = () =>
  Math.max(96, Math.min(260, Math.round((typeof window === "undefined" ? 860 : window.innerHeight) * 0.3)))

/** The team chat and a bot's own chat are drawn larger on the /v2 screen (ProjectV2). Their message box
 * undoes it (zoom 1 / CHAT_ZOOM), so it's the same size as the Chief's. */
export const CHAT_ZOOM = 1.15;
