import React from "react";
import { createRoot } from "react-dom/client";
import "../../app/globals.css";
import { ShadowFloorScreen } from "../../app/admin/floor-control/shadow/shadow-floor-screen";

const sessionId = "00000000-0000-4000-8000-000000000101";
createRoot(document.getElementById("root")!).render(<ShadowFloorScreen enabled initialSessions={[{
  id: sessionId,
  status: "active",
  revision: 1,
  createdAt: new Date().toISOString(),
}]} />);
