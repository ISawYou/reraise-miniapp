import Image from "next/image";

export function TrophyMedal({
  image,
  name,
  earned,
  size = "grid",
}: {
  image: string;
  name: string;
  earned: boolean;
  size?: "compact" | "grid" | "detail";
}) {
  const sizeClass = size === "detail"
    ? "w-48 max-w-full"
    : size === "compact"
      ? "w-10 shrink-0"
      : "w-full max-w-28";

  return (
    <span
      className={`relative ${size === "compact" ? "" : "mx-auto"} block aspect-square ${sizeClass} ${earned ? "drop-shadow-[0_6px_12px_rgba(217,175,79,.24)]" : ""}`}
      data-earned={earned ? "true" : "false"}
    >
      <Image
        src={image}
        alt={earned ? name : `${name}, пока не получена`}
        fill
        sizes={size === "detail" ? "192px" : size === "compact" ? "40px" : "112px"}
        loading="lazy"
        className={`object-contain ${earned ? "" : "grayscale saturate-0 brightness-[.72] opacity-70"}`}
      />
      {!earned ? (
        <span aria-hidden="true" className="absolute bottom-0 right-0 flex h-5 w-5 items-center justify-center rounded-full border border-white/20 bg-[#111713]/95 text-white/75 shadow-sm">
          <svg viewBox="0 0 16 16" className="h-3 w-3" fill="none" stroke="currentColor" strokeWidth="1.5">
            <rect x="3.5" y="7" width="9" height="7" rx="1.5" />
            <path d="M5.5 7V5a2.5 2.5 0 0 1 5 0v2" />
          </svg>
        </span>
      ) : null}
    </span>
  );
}
