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
  size?: "grid" | "detail";
}) {
  return (
    <span
      className={`relative mx-auto block aspect-square ${size === "detail" ? "w-48 max-w-full" : "w-full max-w-28"}`}
      data-earned={earned ? "true" : "false"}
    >
      <Image
        src={image}
        alt={name}
        fill
        sizes={size === "detail" ? "192px" : "112px"}
        loading="lazy"
        className={`object-contain ${earned ? "drop-shadow-[0_8px_14px_rgba(0,0,0,.4)]" : "saturate-[.68] brightness-[.72]"}`}
      />
      {!earned ? (
        <span aria-label="Ещё не получен" className="absolute bottom-1 right-1 rounded-full border border-white/15 bg-[#111713]/95 px-2 py-1 text-[10px] text-white/65">
          Закрыт
        </span>
      ) : null}
    </span>
  );
}
