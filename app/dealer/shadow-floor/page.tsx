import { listDealerShadowSessions } from "@/features/floor-shadow-staff";
import { DealerShadowView } from "./dealer-shadow-view";
export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export default async function DealerShadowFloorPage({ searchParams }: { searchParams: Promise<{ sessionId?: string }> }) {
  const sessions = await listDealerShadowSessions();
  const { sessionId } = await searchParams;
  return <DealerShadowView initialSessions={sessions} requestedSessionId={sessionId ?? null} />;
}
