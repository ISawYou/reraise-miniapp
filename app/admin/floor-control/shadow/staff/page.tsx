import { assertServerActorRole } from "@/lib/admin-auth";
import { listStaffShadowSessions } from "@/features/floor-shadow-staff";
import { ShadowStaffScreen } from "../shadow-staff-screen";
export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export default async function ShadowStaffPage() {
  await assertServerActorRole(["operator"]);
  const sessions = await listStaffShadowSessions();
  return <ShadowStaffScreen initialSessions={sessions} />;
}
