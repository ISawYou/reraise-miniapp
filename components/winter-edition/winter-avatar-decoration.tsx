"use client";

import { useId } from "react";
import { useWinterAppearance } from "./winter-edition-provider";

export function WinterAvatarDecoration({ children, className = "", testId }: Readonly<{ children: React.ReactNode; className?: string; testId?: string }>) {
  const { avatarHats: enabled } = useWinterAppearance();
  const instanceId = useId().replaceAll(":", "");
  return (
    <div className={`winter-avatar-decoration ${className}`} data-testid={testId} data-winter-enabled={enabled ? "true" : "false"}>
      {children}
      {enabled ? (
        <svg className="winter-avatar-hat" viewBox="0 0 128 92" aria-hidden="true" focusable="false">
          <defs>
            <linearGradient id={`winter-velvet-${instanceId}`} x1="20" y1="70" x2="94" y2="13" gradientUnits="userSpaceOnUse">
              <stop stopColor="#671b25" />
              <stop offset=".38" stopColor="#a52c39" />
              <stop offset=".68" stopColor="#c0474b" />
              <stop offset="1" stopColor="#741b2a" />
            </linearGradient>
            <linearGradient id={`winter-velvet-fold-${instanceId}`} x1="32" y1="63" x2="83" y2="23" gradientUnits="userSpaceOnUse">
              <stop stopColor="#e37b72" stopOpacity=".04" />
              <stop offset=".5" stopColor="#ef9a87" stopOpacity=".44" />
              <stop offset="1" stopColor="#641721" stopOpacity=".18" />
            </linearGradient>
            <linearGradient id={`winter-fur-${instanceId}`} x1="33" y1="61" x2="102" y2="81" gradientUnits="userSpaceOnUse">
              <stop stopColor="#fffdf5" />
              <stop offset=".52" stopColor="#e9e5d9" />
              <stop offset="1" stopColor="#c8c4ba" />
            </linearGradient>
            <radialGradient id={`winter-pom-${instanceId}`} cx="35%" cy="28%" r="78%">
              <stop stopColor="#fffef8" />
              <stop offset=".64" stopColor="#eeeae0" />
              <stop offset="1" stopColor="#c9c4b8" />
            </radialGradient>
            <filter id={`winter-hat-shadow-${instanceId}`} x="-20%" y="-20%" width="145%" height="155%" colorInterpolationFilters="sRGB">
              <feDropShadow dx="0" dy="2" stdDeviation="2" floodColor="#000" floodOpacity=".42" />
            </filter>
          </defs>
          <g filter={`url(#winter-hat-shadow-${instanceId})`} transform="rotate(-8 64 48)">
            <path d="M22 69C27 49 40 30 63 17C76 9 89 6 96 10C103 14 99 24 96 33C92 45 100 52 111 60C117 64 113 70 106 72L30 82C23 83 19 77 22 69Z" fill={`url(#winter-velvet-${instanceId})`} />
            <path d="M31 63C42 45 55 31 76 18C83 14 91 12 96 15C94 24 91 31 91 38C75 41 59 51 46 68C41 72 35 71 31 63Z" fill={`url(#winter-velvet-fold-${instanceId})`} />
            <path d="M30 68C49 63 76 60 105 60C111 60 117 64 115 69C113 74 105 77 99 78L32 86C25 87 20 82 22 76C23 72 26 70 30 68Z" fill={`url(#winter-fur-${instanceId})`} />
            <path d="M27 75C45 70 74 66 103 66" fill="none" stroke="#fff" strokeOpacity=".56" strokeWidth="1.7" strokeLinecap="round" />
            <path d="M36 80L39 84M48 78L50 83M61 76L62 81M74 74L74 79M87 72L87 77M100 70L99 75" stroke="#bdb8ae" strokeOpacity=".48" strokeWidth="1.2" strokeLinecap="round" />
            <path d="M49 44C62 30 75 22 88 18" fill="none" stroke="#f2a093" strokeOpacity=".42" strokeWidth="2.4" strokeLinecap="round" />
            <path d="M97 13C101 8 108 8 112 12C116 16 114 23 110 27C106 32 99 32 95 28C91 24 93 17 97 13Z" fill={`url(#winter-pom-${instanceId})`} />
            <path d="M98 15C101 12 105 12 107 14M98 25C101 27 105 26 108 23" fill="none" stroke="#fff" strokeOpacity=".78" strokeWidth="1.3" strokeLinecap="round" />
          </g>
        </svg>
      ) : null}
    </div>
  );
}
