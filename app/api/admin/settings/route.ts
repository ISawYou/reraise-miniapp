import { type NextRequest, NextResponse } from "next/server";
import { setAppSetting } from "@/lib/app-settings";
import { SEASONAL_APPEARANCE_KEY, validateSeasonalAppearance } from "@/config/seasonal-appearance";
import { getSeasonalAppearance } from "@/lib/seasonal-appearance";

// Admin-only write — middleware already verified initData + admin role for /api/admin/*
export async function PATCH(request: NextRequest) {
  try {
    const body = (await request.json()) as {
      show_email_link_prompt?: boolean;
      include_admin_activity?: boolean;
      automatic_achievements_enabled?: boolean;
      seasonal_appearance?: unknown;
    };

    const hasOrdinarySetting = typeof body.show_email_link_prompt === "boolean" || typeof body.include_admin_activity === "boolean" || typeof body.automatic_achievements_enabled === "boolean";
    const seasonal = body.seasonal_appearance === undefined ? undefined : validateSeasonalAppearance(body.seasonal_appearance);
    if (!hasOrdinarySetting && body.seasonal_appearance === undefined) return NextResponse.json({ error: "Invalid payload" }, { status: 400 });
    if (body.seasonal_appearance !== undefined && !seasonal) return NextResponse.json({ error: "Некорректные настройки оформления" }, { status: 400 });

    if (typeof body.show_email_link_prompt === "boolean") {
      await setAppSetting("show_email_link_prompt", body.show_email_link_prompt);
    }

    if (typeof body.include_admin_activity === "boolean") {
      await setAppSetting("include_admin_activity", body.include_admin_activity);
    }

    if (typeof body.automatic_achievements_enabled === "boolean") {
      await setAppSetting("automatic_achievements_enabled", body.automatic_achievements_enabled);
    }

    if (seasonal) {
      await setAppSetting(SEASONAL_APPEARANCE_KEY, seasonal);
    }
    return NextResponse.json({ ok: true });
  } catch (error) {
    console.error("[settings] PATCH error:", error);
    return NextResponse.json({ error: "internal_error" }, { status: 500 });
  }
}

export async function GET() {
  try {
    return NextResponse.json(await getSeasonalAppearance());
  } catch {
    return NextResponse.json({ error: "Не удалось загрузить оформление" }, { status: 500 });
  }
}
