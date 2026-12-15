"use client";

import { useEffect, useId, useState } from "react";
import { useWinterAppearance } from "./winter-edition-provider";

const FLAKES = [
  [5, 13, 34, -11], [12, 9, 28, -19], [19, 15, 38, -7], [26, 10, 31, -23],
  [33, 12, 36, -14], [40, 9, 27, -4], [47, 16, 40, -29], [54, 11, 32, -17],
  [61, 14, 37, -8], [68, 9, 29, -21], [75, 16, 39, -13], [82, 11, 33, -26],
  [89, 13, 35, -6], [96, 9, 30, -18], [23, 8, 42, -31], [58, 9, 44, -24],
  [77, 8, 41, -9], [4, 9, 45, -35],
] as const;

function Snowflake({ size }: { size: number }) {
  return (
    <svg viewBox="0 0 24 24" width={size} height={size} fill="none" stroke="currentColor" strokeWidth="1.25" strokeLinecap="round" aria-hidden="true">
      <path d="M12 2.5v19M3.77 7.25l16.46 9.5M3.77 16.75l16.46-9.5" />
      <path d="m9 4.2 3 2 3-2M9 19.8l3-2 3 2M4.6 10.1l3.25-.2.5-3.1M19.4 13.9l-3.25.2-.5 3.1M4.6 13.9l3.25.2.5 3.1M19.4 10.1l-3.25-.2-.5-3.1" />
      <circle cx="12" cy="12" r="1.15" fill="currentColor" stroke="none" />
    </svg>
  );
}

export function WinterAtmosphere() {
  const { animatedSnow } = useWinterAppearance();
  const [visible, setVisible] = useState(false);
  useEffect(() => {
    const update = () => setVisible(document.visibilityState === "visible");
    update();
    document.addEventListener("visibilitychange", update);
    return () => document.removeEventListener("visibilitychange", update);
  }, []);

  if (!animatedSnow) return null;
  return (
    <div aria-hidden="true" className={`winter-snow ${visible ? "is-visible" : ""}`}>
      {FLAKES.map(([left, size, duration, delay], index) => (
        <span
          key={index}
          className={`winter-snowflake winter-snowflake-${index % 3}`}
          style={{ left: `${left}%`, width: size, height: size, animationDuration: `${duration}s`, animationDelay: `${delay}s` }}
        >
          <Snowflake size={size} />
        </span>
      ))}
    </div>
  );
}

const LIGHTS = [
  { x: 8, y: 22, color: "amber" }, { x: 19, y: 32, color: "ivory" },
  { x: 31, y: 39, color: "champagne" }, { x: 43, y: 43, color: "amber" },
  { x: 56, y: 43, color: "ivory" }, { x: 68, y: 39, color: "champagne" },
  { x: 81, y: 31, color: "amber" }, { x: 93, y: 21, color: "ivory" },
];

export function WinterGarland({ className = "" }: { className?: string }) {
  const { garlands } = useWinterAppearance();
  const instanceId = useId().replaceAll(":", "");
  const [visible, setVisible] = useState(false);
  useEffect(() => {
    const update = () => setVisible(document.visibilityState === "visible");
    update();
    document.addEventListener("visibilitychange", update);
    return () => document.removeEventListener("visibilitychange", update);
  }, []);

  if (!garlands) return null;
  return (
    <div aria-hidden="true" className={`winter-garland ${className} ${visible ? "is-visible" : ""}`}>
      <svg viewBox="0 0 390 64" preserveAspectRatio="none">
        <defs>
          <linearGradient id={`garland-wire-${instanceId}`} x1="0" x2="1" y1="0" y2="0">
            <stop stopColor="#816a3c" stopOpacity=".15" />
            <stop offset=".5" stopColor="#d0ad63" stopOpacity=".68" />
            <stop offset="1" stopColor="#816a3c" stopOpacity=".15" />
          </linearGradient>
          <radialGradient id={`bulb-glass-${instanceId}`} cx="35%" cy="25%" r="80%">
            <stop stopColor="#fff9dd" />
            <stop offset=".35" stopColor="#f3d48a" />
            <stop offset="1" stopColor="#a77537" />
          </radialGradient>
          <filter id={`bulb-glow-${instanceId}`} x="-250%" y="-250%" width="600%" height="600%" colorInterpolationFilters="sRGB">
            <feGaussianBlur stdDeviation="4.2" />
          </filter>
        </defs>
        <path className="winter-garland-wire" d="M-8 9 C42 13 61 19 82 25 S135 43 168 47 S223 48 251 43 S322 24 398 9" fill="none" stroke={`url(#garland-wire-${instanceId})`} strokeWidth="1.5" />
        {LIGHTS.map((light, index) => {
          const x = light.x * 3.9;
          const y = light.y;
          const drop = 8 + Math.round((light.y / 43) * 3);
          return (
            <g key={light.x} className={`winter-bulb winter-bulb-${light.color}`} style={{ animationDelay: `${(index % 4) * -0.8}s` }} transform={`translate(${x} ${y})`}>
              <path d={`M0 0v${drop}`} fill="none" stroke="#9b7b45" strokeOpacity=".7" strokeWidth="1" />
              <path d={`M-2 ${drop - 1}h4v3h-4z`} rx="1" fill="#8e744b" />
          <ellipse className="winter-bulb-halo" cy={drop + 8} rx="9.2" ry="12" fill="currentColor" filter={`url(#bulb-glow-${instanceId})`} />
          <path className="winter-bulb-glass" d={`M-5.1 ${drop + 2} C-5.1 ${drop - 2} 5.1 ${drop - 2} 5.1 ${drop + 2} C5.1 ${drop + 9} 2.4 ${drop + 13} 0 ${drop + 14} C-2.4 ${drop + 13} -5.1 ${drop + 9} -5.1 ${drop + 2}Z`} fill={`url(#bulb-glass-${instanceId})`} />
          <ellipse cx="-1.8" cy={drop + 4} rx="1.45" ry="2.5" fill="#fffdf2" fillOpacity=".94" />
            </g>
          );
        })}
      </svg>
    </div>
  );
}

export function WinterEvergreenCorners({ className = "" }: { className?: string }) {
  const { garlands } = useWinterAppearance();
  const instanceId = useId().replaceAll(":", "");
  if (!garlands) return null;

  return (
    <div aria-hidden="true" className={`winter-evergreen-corners ${className}`}>
      <svg viewBox="0 0 390 68" preserveAspectRatio="none">
        <defs>
          <linearGradient id={`winter-evergreen-needles-${instanceId}`} x1="0" x2="1" y1="0" y2="1">
            <stop stopColor="#466b4d" stopOpacity=".68" />
            <stop offset="1" stopColor="#9b824b" stopOpacity=".5" />
          </linearGradient>
          <radialGradient id={`winter-evergreen-gold-${instanceId}`} cx="34%" cy="28%" r="78%">
            <stop stopColor="#fff1bb" />
            <stop offset=".42" stopColor="#d5b060" />
            <stop offset="1" stopColor="#8b672e" />
          </radialGradient>
        </defs>
        <g fill="none" stroke={`url(#winter-evergreen-needles-${instanceId})`} strokeLinecap="round">
          <path d="M-10 4C18 13 32 26 57 57" strokeWidth="2.3" />
          <path d="m4 10 5-7m1 12 8-7m-2 14 9-9m-4 17 10-10m-3 18 10-10m-1 16 11-10M385 4c-28 9-42 22-67 53" strokeWidth="1.6" />
          <path d="m376 10-5-7m-1 12-8-7m2 14-9-9m4 17-10-10m3 18-10-10m1 16-11-10" strokeWidth="1.6" />
        </g>
        <g fill={`url(#winter-evergreen-gold-${instanceId})`} stroke="#f2d89b" strokeOpacity=".52" strokeWidth=".6">
          <circle cx="14" cy="19" r="4.2" /><circle cx="49" cy="39" r="3.2" />
          <circle cx="376" cy="19" r="4.2" /><circle cx="341" cy="39" r="3.2" />
        </g>
        <g fill="#f7e7bd" fillOpacity=".72">
          <circle cx="12.5" cy="17.5" r="1.15" /><circle cx="374.5" cy="17.5" r="1.15" />
        </g>
      </svg>
    </div>
  );
}

export function WinterDivider() {
  const { holidayBanner } = useWinterAppearance();
  if (!holidayBanner) return null;
  return (
    <div aria-hidden="true" className="winter-divider">
      <span />
      <svg viewBox="0 0 24 24" fill="none"><path d="M12 2.5v19M3.8 7.25l16.4 9.5M3.8 16.75l16.4-9.5M8.8 4.3 12 6.4l3.2-2.1M8.8 19.7 12 17.6l3.2 2.1" /></svg>
      <span />
    </div>
  );
}
