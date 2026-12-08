/**
 * Claude's spark mark (the icon set has OpenAI's logo but not Claude's): uneven rays round a centre,
 * drawn in currentColor. Takes the same props the icon set's icons do, so it fits where they go.
 */
const RAYS: [number, number][] = [
  // [angle in degrees, length]: uneven on purpose, like the mark
  [0, 10.5], [28, 8.4], [61, 10], [92, 8], [118, 10.3], [151, 8.6],
  [180, 10], [209, 8.2], [240, 10.4], [271, 8.4], [299, 9.8], [331, 8.1],
];

export default function ClaudeLogo({ size = 16, weight, ...rest }: { size?: number | string; weight?: string } & React.SVGProps<SVGSVGElement>) {
  const width = weight === "bold" ? 2.5 : 2.1;
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeLinecap="round" aria-hidden {...rest}>
      {RAYS.map(([deg, len]) => {
        const a = (deg * Math.PI) / 180;
        // Rounded: the server and the browser can differ in the last digits, and React then flags the page.
        const at = (r: number, f: (x: number) => number) => Math.round((12 + f(a) * r) * 1000) / 1000;
        return (
          <line
            key={deg}
            x1={at(1.4, Math.cos)}
            y1={at(1.4, Math.sin)}
            x2={at(len, Math.cos)}
            y2={at(len, Math.sin)}
            strokeWidth={width}
          />
        );
      })}
    </svg>
  );
}
