import { NextResponse } from "next/server";
import { createNextSeason, previewNextSeason } from "@/features/seasons";
import {
  SeasonTransitionRejectedError,
  type SeasonTransitionInput,
} from "@/lib/season-transition";
import { InvalidSeasonRangeError, SeasonRangeOverlapError } from "@/lib/season-resolver";

type Body = SeasonTransitionInput & {
  action?: "preview" | "apply";
  confirmed?: boolean;
};

function parseBody(value: unknown): Body {
  if (!value || typeof value !== "object") throw new Error("Пустое тело запроса");
  const body = value as Partial<Body>;
  const next = body.next;
  if (
    typeof body.currentSeasonId !== "string" ||
    typeof body.currentEndDate !== "string" ||
    !next ||
    typeof next.title !== "string" ||
    typeof next.start_date !== "string" ||
    (next.end_date !== null && typeof next.end_date !== "string")
  ) {
    throw new Error("Укажите текущий сезон, дату его окончания и даты следующего сезона");
  }
  return {
    currentSeasonId: body.currentSeasonId,
    currentEndDate: body.currentEndDate,
    next: {
      title: next.title,
      start_date: next.start_date,
      end_date: next.end_date,
    },
    action: body.action ?? "preview",
    confirmed: body.confirmed,
  };
}
export async function POST(request: Request) {
  try {
    const body = parseBody(await request.json().catch(() => null));
    const input: SeasonTransitionInput = {
      currentSeasonId: body.currentSeasonId,
      currentEndDate: body.currentEndDate,
      next: body.next,
    };

    if (body.action === "apply") {
      if (body.confirmed !== true) {
        return NextResponse.json(
          { error: "Сначала подтвердите предварительный просмотр конфигурации" },
          { status: 400 }
        );
      }
      const result = await createNextSeason(input);
      return NextResponse.json(result);
    }

    return NextResponse.json({ preview: await previewNextSeason(input) });
  } catch (error) {
    if (
      error instanceof InvalidSeasonRangeError ||
      error instanceof SeasonRangeOverlapError ||
      error instanceof SeasonTransitionRejectedError
    ) {
      return NextResponse.json({ error: error.message }, { status: 409 });
    }
    return NextResponse.json(
      { error: error instanceof Error ? error.message : "Не удалось подготовить переход сезона" },
      { status: 400 }
    );
  }
}
