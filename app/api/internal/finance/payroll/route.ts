import { NextResponse } from "next/server";
import { getFinancePayrollExport, InvalidFinancePayrollRangeError } from "@/features/finance-payroll-export";
import { verifyFinanceSyncRequest } from "@/lib/finance-sync-auth";

// Read-only staff payout source for the separate Finance app. Uses the
// existing FINANCE_SYNC_TOKEN bearer contract; never returns contacts or
// accepts writes. All results are explicitly non-cacheable.
export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  if (!verifyFinanceSyncRequest(request)) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401, headers: { "Cache-Control": "no-store" } });
  }

  const params = new URL(request.url).searchParams;
  const from = params.get("from") ?? "";
  const to = params.get("to") ?? "";
  try {
    const data = await getFinancePayrollExport({ from, to });
    return NextResponse.json(data, { headers: { "Cache-Control": "private, no-store, max-age=0" } });
  } catch (error) {
    if (error instanceof InvalidFinancePayrollRangeError) {
      return NextResponse.json({ error: "Укажите корректный период не более 31 дня" }, { status: 400, headers: { "Cache-Control": "no-store" } });
    }
    return NextResponse.json({ error: "Не удалось получить сводку смен" }, { status: 500, headers: { "Cache-Control": "no-store" } });
  }
}
