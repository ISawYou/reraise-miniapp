import assert from "node:assert/strict";
import test from "node:test";
import { resolveLocalShadowRoleRequest } from "../local-only/floor-shadow-lan-gateway.mjs";

test("role routing ignores utm query parameters and keeps canonical local role path", () => {
  const result = resolveLocalShadowRoleRequest("GET", "/frontdesk?utm_source=club&utm_campaign=qa");
  assert.equal(result.kind, "role");
  assert.equal(result.key, "frontdesk");
  assert.equal(result.role.path, "/admin/floor-control/shadow/staff");
});

test("untrusted query parameters do not select a different local user or session", () => {
  const result = resolveLocalShadowRoleRequest("GET", "/pitboss?sessionId=attacker&role=admin");
  assert.equal(result.kind, "role");
  assert.equal(result.key, "pitboss");
  assert.equal(result.role.path, "/admin/floor-control/shadow/staff");
});

test("role routes remain GET-only after query normalization", () => {
  assert.deepEqual(resolveLocalShadowRoleRequest("POST", "/frontdesk?utm_source=qa"), {
    kind: "method_not_allowed",
    allow: "GET",
  });
});

test("other methods and search parameters continue through the authenticated app proxy", () => {
  const result = resolveLocalShadowRoleRequest("POST", "/api/admin/floor-control/shadow/staff/commands?utm_source=qa");
  assert.equal(result.kind, "proxy");
  assert.equal(result.url.pathname, "/api/admin/floor-control/shadow/staff/commands");
  assert.equal(result.url.searchParams.get("utm_source"), "qa");
});
