import { describe, expect, it } from "vitest";
import { filterShadowPrintJobsForSession } from "@/lib/floor-shadow-print-jobs";

describe("session-scoped Floor Control print jobs", () => {
  it("hides other-session and standalone stale tickets while retaining reprints of this session", () => {
    const jobs = [
      { id: "shadow:qa-a:event:7:seat" },
      { id: "shadow:qa-b:event:2:seat" },
      { id: "shadow:qa-b:event:2:seat:reprint:copy-1", parentId: "shadow:qa-a:event:7:seat" },
      { id: "test:old-test-ticket" },
    ];
    expect(filterShadowPrintJobsForSession(jobs, "qa-a")).toEqual([jobs[0], jobs[2]]);
  });
});
