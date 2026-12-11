"use client";

import { useWinterEdition } from "./winter-edition-provider";

export function WinterAvatarDecoration({ children, className = "", testId }: Readonly<{ children: React.ReactNode; className?: string; testId?: string }>) {
  const enabled = useWinterEdition();
  return (
    <span className={`winter-avatar-decoration ${className}`} data-testid={testId} data-winter-enabled={enabled ? "true" : "false"}>
      {children}
      {enabled ? <span className="winter-avatar-hat" aria-hidden="true"><span className="winter-avatar-hat-cone" /><span className="winter-avatar-hat-trim" /><span className="winter-avatar-hat-pompom" /></span> : null}
    </span>
  );
}
