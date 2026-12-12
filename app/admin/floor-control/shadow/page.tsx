import { assertServerActorRole } from "@/lib/admin-auth";
import { isShadowFloorEnabled, listShadowSessions } from "@/features/floor-shadow";
import { ShadowFloorScreen } from "@/app/admin/floor-control/shadow/shadow-floor-screen";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export default async function ShadowFloorPage() {
  await assertServerActorRole(["admin"]);
  const enabled = isShadowFloorEnabled();
  const sessions = enabled ? await listShadowSessions() : [];
  return <ShadowFloorScreen enabled={enabled} initialSessions={sessions} />;
}
