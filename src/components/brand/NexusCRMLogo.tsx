import type { CSSProperties } from "react";

export type NexusCRMLogoTone = "auto" | "light" | "dark" | "white" | "navy";

export interface NexusCRMLogoProps {
  variant?: "symbol" | "horizontal";
  tone?: NexusCRMLogoTone;
  decorative?: boolean;
  className?: string;
}

const TONE_CLASS: Record<NexusCRMLogoTone, string> = {
  auto: "text-[#0a1a3f] dark:text-white",
  light: "text-[#0a1a3f]",
  dark: "text-white",
  white: "text-white",
  navy: "text-[#0a1a3f]",
};

const TONE_STYLE: Partial<Record<NexusCRMLogoTone, CSSProperties>> = {
  light: {
    "--logo-mid": "#1d4ed8",
    "--logo-accent": "#12a9d2",
  } as CSSProperties,
  dark: {
    "--logo-mid": "#6f9bff",
    "--logo-accent": "#22c3e6",
  } as CSSProperties,
  white: {
    "--logo-mid": "#ffffff",
    "--logo-accent": "#ffffff",
  } as CSSProperties,
  navy: {
    "--logo-mid": "#0a1a3f",
    "--logo-accent": "#0a1a3f",
  } as CSSProperties,
};

/**
 * Logotipo oficial do NexusCRM.
 * Primeira haste e texto usam currentColor; demais peças usam --logo-mid e --logo-accent.
 * Use tone="auto" para adaptar entre Light e Dark mode via globals.css,
 * ou force "light" / "dark" / "white" / "navy" para garantir contraste em fundos fixos.
 */
export function NexusCRMLogo({
  variant = "horizontal",
  tone = "auto",
  decorative = false,
  className,
}: NexusCRMLogoProps) {
  const symbol = variant === "symbol";
  const mergedClassName = [TONE_CLASS[tone], className].filter(Boolean).join(" ");

  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      viewBox={symbol ? "4 4 40 40" : "4 4 213.4 40"}
      role={decorative ? undefined : "img"}
      aria-label={decorative ? undefined : "NexusCRM"}
      aria-hidden={decorative ? "true" : undefined}
      style={TONE_STYLE[tone]}
      className={mergedClassName}
    >
      <rect x="4.2" y="5" width="8.4" height="8.4" rx="4.2" fill="currentColor" />
      <rect x="4.2" y="16" width="8.4" height="26" rx="4.2" fill="currentColor" />
      <rect x="14.6" y="14" width="8.4" height="18" rx="4.2" fill="var(--logo-mid, #1d4ed8)" />
      <rect x="25.0" y="24" width="8.4" height="18" rx="4.2" fill="var(--logo-mid, #1d4ed8)" />
      <rect x="35.4" y="5" width="8.4" height="8.4" rx="4.2" fill="var(--logo-accent, #12a9d2)" />
      <rect x="35.4" y="16" width="8.4" height="26" rx="4.2" fill="var(--logo-accent, #12a9d2)" />
      {!symbol && (
        <path
          fill="currentColor"
          d="M56.44 42V18.1H59.67L61.07 22.74V42ZM72.97 42 58.78 23.64 59.67 18.1 73.86 36.46ZM72.97 42 71.65 37.52V18.1H76.29V42ZM87.84 42.36Q85.27 42.36 83.25 41.25Q81.23 40.15 80.07 38.2Q78.9 36.25 78.9 33.79Q78.9 31.34 80.05 29.41Q81.19 27.47 83.16 26.35Q85.12 25.22 87.55 25.22Q89.91 25.22 91.72 26.28Q93.54 27.34 94.58 29.19Q95.61 31.04 95.61 33.41Q95.61 33.85 95.56 34.31Q95.51 34.77 95.39 35.34L81.57 35.36V32.05L93.32 32.02L91.5 33.39Q91.45 31.93 90.98 30.95Q90.52 29.96 89.66 29.45Q88.8 28.93 87.53 28.93Q86.2 28.93 85.23 29.51Q84.25 30.1 83.72 31.17Q83.19 32.23 83.19 33.72Q83.19 35.22 83.75 36.32Q84.32 37.42 85.36 38.01Q86.41 38.6 87.81 38.6Q89.05 38.6 90.08 38.17Q91.11 37.74 91.86 36.89L94.47 39.53Q93.27 40.93 91.55 41.64Q89.83 42.36 87.84 42.36ZM107.5 42 103.18 35.34 102.27 34.67 95.87 25.58H101.16L105.11 31.61L105.98 32.24L112.75 42ZM95.55 42 102.23 32.62 104.8 35.63 100.57 42ZM106.13 34.62 103.54 31.64 107.45 25.58H112.44ZM121.32 42.36Q119.16 42.36 117.47 41.43Q115.79 40.5 114.84 38.87Q113.89 37.24 113.89 35.11V25.58H118.36V35Q118.36 36.02 118.71 36.74Q119.06 37.47 119.73 37.85Q120.4 38.24 121.33 38.24Q122.72 38.24 123.5 37.39Q124.27 36.54 124.27 35V25.58H128.74V35.11Q128.74 37.27 127.8 38.9Q126.85 40.53 125.18 41.44Q123.51 42.36 121.32 42.36ZM137.23 42.38Q135.82 42.38 134.48 42.01Q133.15 41.64 132.02 40.97Q130.9 40.29 130.08 39.35L132.74 36.66Q133.58 37.61 134.7 38.09Q135.81 38.58 137.17 38.58Q138.26 38.58 138.82 38.26Q139.39 37.95 139.39 37.34Q139.39 36.66 138.79 36.3Q138.19 35.93 137.25 35.66Q136.3 35.4 135.26 35.09Q134.21 34.77 133.26 34.24Q132.32 33.7 131.72 32.76Q131.13 31.83 131.13 30.34Q131.13 28.77 131.9 27.61Q132.67 26.46 134.09 25.82Q135.51 25.18 137.46 25.18Q139.49 25.18 141.14 25.89Q142.8 26.6 143.87 28.02L141.2 30.7Q140.45 29.8 139.51 29.39Q138.56 28.98 137.5 28.98Q136.5 28.98 135.97 29.28Q135.45 29.58 135.45 30.13Q135.45 30.74 136.05 31.08Q136.64 31.42 137.59 31.67Q138.53 31.93 139.57 32.25Q140.61 32.58 141.56 33.16Q142.5 33.73 143.09 34.68Q143.69 35.63 143.69 37.16Q143.69 39.56 141.95 40.97Q140.2 42.38 137.23 42.38ZM158.09 42.34Q155.54 42.34 153.37 41.41Q151.2 40.49 149.58 38.82Q147.97 37.15 147.09 34.94Q146.21 32.73 146.21 30.19Q146.21 27.65 147.08 25.45Q147.96 23.24 149.57 21.59Q151.18 19.94 153.34 19Q155.51 18.06 158.05 18.06Q160.84 18.06 162.95 19.02Q165.07 19.97 166.68 21.62L164.5 23.8Q163.37 22.54 161.74 21.84Q160.12 21.13 158.05 21.13Q156.18 21.13 154.62 21.8Q153.06 22.46 151.91 23.68Q150.75 24.9 150.13 26.56Q149.5 28.22 149.5 30.19Q149.5 32.17 150.13 33.83Q150.76 35.5 151.91 36.72Q153.06 37.95 154.63 38.61Q156.19 39.27 158.06 39.27Q160.27 39.27 161.91 38.55Q163.54 37.83 164.67 36.57L166.85 38.75Q165.25 40.43 163.05 41.38Q160.86 42.34 158.09 42.34ZM172.37 31.72V29.05H178.77Q180.83 29.05 181.95 28Q183.07 26.95 183.07 25.13Q183.07 23.43 181.96 22.31Q180.86 21.2 178.8 21.2H172.37V18.4H178.88Q181.14 18.4 182.8 19.27Q184.47 20.14 185.37 21.64Q186.28 23.15 186.28 25.08Q186.28 27.08 185.37 28.57Q184.47 30.07 182.8 30.89Q181.14 31.72 178.88 31.72ZM170.22 42V18.4H173.43V42ZM183.82 42 175.27 31.43 178.3 30.38 187.88 42ZM190.62 42V18.4H192.86L202.86 34.83H201.34L211.34 18.4H213.58V42H210.38V24.01L211.11 24.21L203.22 37.16H200.98L193.09 24.21L193.82 24.01V42Z"
        />
      )}
    </svg>
  );
}
