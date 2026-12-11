import { NextResponse } from "next/server";
import { getWinterEditionConfig } from "@/config/winter-edition";

export const dynamic = "force-dynamic";

export function GET() {
  return NextResponse.json(getWinterEditionConfig(), {
    headers: { "Cache-Control": "no-store, max-age=0" },
  });
}
