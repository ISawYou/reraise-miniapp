"use client";

import { useWinterAppearance } from "./winter-edition-provider";

export function WinterAvatarDecoration({ children, className = "", testId }: Readonly<{ children: React.ReactNode; className?: string; testId?: string }>) {
  const { avatarHats: enabled } = useWinterAppearance();
  return (
    <div className={`winter-avatar-decoration ${className}`} data-testid={testId} data-winter-enabled={enabled ? "true" : "false"}>
      {children}
      {enabled ? <span className="winter-avatar-hat" aria-hidden="true"><span className="winter-avatar-hat-cone" /><span className="winter-avatar-hat-trim" /><span className="winter-avatar-hat-pompom" /></span> : null}
    </div>
  );
}
