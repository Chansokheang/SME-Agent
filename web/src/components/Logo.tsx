/**
 * Stackee mark: three offset bricks, a stack that hints at an S, in the app's own near-black and greys.
 * Keep in sync with src/app/icon.svg (the favicon).
 */
export default function Logo({ size = 32, className = "" }: { size?: number; className?: string }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 64 64"
      aria-hidden="true"
      className={className}
      xmlns="http://www.w3.org/2000/svg"
    >
      <rect x="4" y="4" width="56" height="56" rx="14" fill="#171717" />
      <rect x="22" y="14" width="28" height="10" rx="5" fill="#FFFFFF" />
      <rect x="14" y="27" width="28" height="10" rx="5" fill="#A1A1A1" />
      <rect x="22" y="40" width="28" height="10" rx="5" fill="#FFFFFF" />
    </svg>
  );
}
