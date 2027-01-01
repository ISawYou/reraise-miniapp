import { describe, expect, it } from "vitest";
import { isAdminRouteAllowedForOperator } from "@/lib/admin-permissions";

// The elimination-correction feature (return-to-game, reorder-eliminations)
// must be usable by the same operational Admin/operator who is already
// allowed to mark eliminations -- not a new, broader capability, and not
// restricted to Super Admin only. See features/tournament-sheet-sync.ts's
// setTournamentPlayerEliminationThroughSheet / reorderTournamentEliminationsThroughSheet.
describe("isAdminRouteAllowedForOperator -- elimination correction routes", () => {
  it("allows an operator to return a player to the game (same tier as /eliminate)", () => {
    expect(
      isAdminRouteAllowedForOperator("POST", "/api/admin/tournaments/t1/return-to-game")
    ).toBe(true);
  });

  it("allows an operator to save a corrected elimination order", () => {
    expect(
      isAdminRouteAllowedForOperator("POST", "/api/admin/tournaments/t1/reorder-eliminations")
    ).toBe(true);
  });

  it("still denies an unrelated Super-Admin-only route -- this change did not widen operator access generally", () => {
    expect(isAdminRouteAllowedForOperator("DELETE", "/api/admin/tournaments/t1")).toBe(false);
    expect(isAdminRouteAllowedForOperator("POST", "/api/admin/dealers/rates")).toBe(false);
  });

  it("only accepts POST for the new routes -- GET/DELETE are not on the allowlist", () => {
    expect(
      isAdminRouteAllowedForOperator("GET", "/api/admin/tournaments/t1/return-to-game")
    ).toBe(false);
    expect(
      isAdminRouteAllowedForOperator("DELETE", "/api/admin/tournaments/t1/reorder-eliminations")
    ).toBe(false);
  });
});

// Operator gets exactly two new operational actions: toggle the existing
// fixed "Чай" allowance on a dealer shift, and approve a pending nickname
// submission as-is. Neither widens operator access to the surrounding
// Super-Admin-only capabilities (shift corrections / reject / edit /
// block / delete).
describe("isAdminRouteAllowedForOperator -- dealer 'Чай' + nickname approval", () => {
  it("allows an operator to toggle the dealer shift taxi allowance", () => {
    expect(
      isAdminRouteAllowedForOperator(
        "PATCH",
        "/api/admin/dealers/shifts/s1/taxi-allowance"
      )
    ).toBe(true);
  });

  it("still denies the broad Super-Admin-only shift-correction route -- rate/timestamps/reassignment stay locked", () => {
    expect(isAdminRouteAllowedForOperator("PATCH", "/api/admin/dealers/shifts/s1")).toBe(
      false
    );
  });

  it("allows an operator to read the pending-nicknames queue", () => {
    expect(isAdminRouteAllowedForOperator("GET", "/api/admin/nicknames/pending")).toBe(true);
  });

  it("allows an operator to approve a pending nickname", () => {
    expect(
      isAdminRouteAllowedForOperator("PATCH", "/api/admin/nicknames/p1/approve")
    ).toBe(true);
  });

  it("still denies the generic nickname PATCH (reject / set_admin_display_name) and player block/delete", () => {
    expect(isAdminRouteAllowedForOperator("PATCH", "/api/admin/nicknames/p1")).toBe(false);
    expect(isAdminRouteAllowedForOperator("PATCH", "/api/admin/players/p1")).toBe(false);
    expect(isAdminRouteAllowedForOperator("DELETE", "/api/admin/players/p1")).toBe(false);
  });
});

// Poker Clock finish retry (product item #8) -- same operator tier as
// completing the tournament itself (POST .../complete-free), since this
// route is strictly narrower: it never touches rating/results/GS, only
// retries the post-completion Poker Clock side effect.
describe("isAdminRouteAllowedForOperator -- Poker Clock finish retry", () => {
  it("allows an operator to retry the Poker Clock finish for a tournament, same tier as completing it", () => {
    expect(
      isAdminRouteAllowedForOperator("POST", "/api/admin/tournaments/t1/poker-clock/finish")
    ).toBe(true);
  });

  it("only accepts POST -- GET/DELETE are not on the allowlist", () => {
    expect(
      isAdminRouteAllowedForOperator("GET", "/api/admin/tournaments/t1/poker-clock/finish")
    ).toBe(false);
    expect(
      isAdminRouteAllowedForOperator("DELETE", "/api/admin/tournaments/t1/poker-clock/finish")
    ).toBe(false);
  });
});

describe("isAdminRouteAllowedForOperator -- Advent gift handoff only", () => {
  it("allows read and confirm for issued gifts, while denying campaign editing and other verbs", () => {
    expect(isAdminRouteAllowedForOperator("GET", "/api/admin/advent/2026/issue")).toBe(true);
    expect(isAdminRouteAllowedForOperator("POST", "/api/admin/advent/2026/issue")).toBe(true);
    expect(isAdminRouteAllowedForOperator("PUT", "/api/admin/advent/2026")).toBe(false);
    expect(isAdminRouteAllowedForOperator("GET", "/api/admin/advent/2026")).toBe(false);
    expect(isAdminRouteAllowedForOperator("DELETE", "/api/admin/advent/2026/issue")).toBe(false);
  });
});

describe("isAdminRouteAllowedForOperator -- AWARDS 2026 Super Admin only", () => {
  it("keeps the confidential roster and grant endpoint unavailable to operators", () => {
    expect(isAdminRouteAllowedForOperator("GET", "/api/admin/awards/2026")).toBe(false);
    expect(isAdminRouteAllowedForOperator("POST", "/api/admin/awards/2026")).toBe(false);
  });
});

// RELEASE A -- Admin Operations. Referral simplification: operator may
// view the player list and edit ONLY referral_count via the narrow
// count-only route; the generic bundled-action route (free-reentry
// balance, Yandex review bonus) stays Super-Admin-only.
describe("isAdminRouteAllowedForOperator -- referral simplification", () => {
  it("allows an operator to list players for the referral page", () => {
    expect(isAdminRouteAllowedForOperator("GET", "/api/admin/referral")).toBe(true);
  });

  it("allows an operator to set a player's referral_count via the narrow route", () => {
    expect(isAdminRouteAllowedForOperator("PATCH", "/api/admin/referral/p1/count")).toBe(true);
  });

  it("still denies the generic bundled-action referral route -- free-reentry balance and Yandex review bonus stay Super-Admin-only", () => {
    expect(isAdminRouteAllowedForOperator("PATCH", "/api/admin/referral/p1")).toBe(false);
  });
});

// RELEASE A -- Royal Flush manual achievement moderation for operator.
// Only the narrow manual-grant/revoke surface is allowlisted; the global
// resync tool and visuals editing stay Super-Admin-only.
describe("isAdminRouteAllowedForOperator -- manual achievement moderation", () => {
  it("allows an operator to list a player's manual achievements", () => {
    expect(isAdminRouteAllowedForOperator("GET", "/api/admin/achievements/manual")).toBe(true);
  });

  it("allows an operator to grant a manual achievement (server-side assertManualAchievement still rejects non-MANUAL codes)", () => {
    expect(isAdminRouteAllowedForOperator("POST", "/api/admin/achievements/manual")).toBe(true);
  });

  it("allows an operator to revoke a manual achievement", () => {
    expect(isAdminRouteAllowedForOperator("DELETE", "/api/admin/achievements/manual")).toBe(true);
  });

  it("still denies the global achievement resync tool", () => {
    expect(isAdminRouteAllowedForOperator("POST", "/api/admin/achievements/resync")).toBe(false);
  });

  it("still denies achievement visuals editing", () => {
    expect(isAdminRouteAllowedForOperator("GET", "/api/admin/achievements/visuals")).toBe(false);
    expect(isAdminRouteAllowedForOperator("PUT", "/api/admin/achievements/visuals")).toBe(false);
  });
});

// RELEASE A -- Admin Shifts. Self-service start/end/history live OUTSIDE
// /api/admin/** entirely (/api/admin-shift/me/*, same pattern as
// /api/dealer/me) so this allowlist does not apply to them at all -- they
// are gated instead by assertServerActorRole(["admin","operator"]) inside
// each route. Only the Super-Admin management surface lives under
// /api/admin/** and must stay off this allowlist.
describe("isAdminRouteAllowedForOperator -- admin shifts management stays Super-Admin-only", () => {
  it("denies listing all admin shifts", () => {
    expect(isAdminRouteAllowedForOperator("GET", "/api/admin/admin-shifts")).toBe(false);
  });

  it("denies editing an admin shift's amount", () => {
    expect(isAdminRouteAllowedForOperator("PATCH", "/api/admin/admin-shifts/s1")).toBe(false);
  });

  // Historical backfill / full correction (create, and edit
  // tournament+timestamps+amount together) is a Super Admin-only follow-up
  // to Release A -- neither the new POST route nor the extended PATCH
  // route is added to the operator allowlist.
  it("denies creating a historical admin shift", () => {
    expect(isAdminRouteAllowedForOperator("POST", "/api/admin/admin-shifts")).toBe(false);
  });

  it("denies the full correction PATCH the same way as the amount-only PATCH -- the allowlist is method+path based, not body based", () => {
    expect(isAdminRouteAllowedForOperator("PATCH", "/api/admin/admin-shifts/s1")).toBe(false);
  });

  // Super Admin closing another admin's forgotten-open shift -- a
  // dedicated route, kept off the allowlist just like the rest of this
  // management surface (see the "SUPER ADMIN CLOSE" work above
  // features/admin-shifts.ts's closeAdminShiftAsSuperAdmin).
  it("denies closing another admin's open shift", () => {
    expect(isAdminRouteAllowedForOperator("POST", "/api/admin/admin-shifts/s1/close")).toBe(false);
  });
});
