"use client";

import { useEffect, useState } from "react";
import { useWinterAppearance } from "./winter-edition-provider";

export function WinterAtmosphere() {
  const { animatedSnow } = useWinterAppearance();
  const [visible, setVisible] = useState(false);
  useEffect(() => {
    const update = () => setVisible(document.visibilityState === "visible");
    update(); document.addEventListener("visibilitychange", update);
    return () => document.removeEventListener("visibilitychange", update);
  }, []);
  if (!animatedSnow) return null;
  return <div aria-hidden="true" className={`winter-snow ${visible ? "is-visible" : ""}`}><i /><i /><i /><i /><i /><i /><i /><i /><i /><i /><i /><i /></div>;
}

export function WinterGarland() {
  const { garlands } = useWinterAppearance();
  const [visible, setVisible] = useState(false);
  useEffect(() => {
    const update = () => setVisible(document.visibilityState === "visible");
    update(); document.addEventListener("visibilitychange", update);
    return () => document.removeEventListener("visibilitychange", update);
  }, []);
  if (!garlands) return null;
  return <div aria-hidden="true" className={`winter-garland ${visible ? "is-visible" : ""}`}><svg viewBox="0 0 360 42" preserveAspectRatio="none"><path d="M0 5 Q90 34 180 5 T360 5" fill="none" stroke="rgba(201,168,76,.45)" strokeWidth="1.5"/><circle cx="45" cy="21" r="3"/><circle cx="105" cy="25" r="3"/><circle cx="180" cy="5" r="3"/><circle cx="255" cy="25" r="3"/><circle cx="315" cy="21" r="3"/></svg></div>;
}
