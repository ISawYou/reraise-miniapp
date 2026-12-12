import { NextResponse } from "next/server";
import { getSeasonalAppearance } from "@/lib/seasonal-appearance";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    return NextResponse.json(await getSeasonalAppearance(), {
    headers: { "Cache-Control": "no-store, max-age=0" },
    });
  } catch {
    return NextResponse.json({ enabled: false, avatarHats: false, animatedSnow: false, garlands: false, holidayBanner: false }, { headers: { "Cache-Control": "no-store, max-age=0" } });
  }
}
