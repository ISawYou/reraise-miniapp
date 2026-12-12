import { listDealerShadowSessions } from "@/features/floor-shadow-staff";
import { DealerShadowView } from "./dealer-shadow-view";
export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export default async function DealerShadowFloorPage() {
  const sessions = await listDealerShadowSessions();
  return <DealerShadowView initialSessions={sessions} />;
}
