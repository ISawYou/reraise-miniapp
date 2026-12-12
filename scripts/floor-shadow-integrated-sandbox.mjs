process.env.FLOOR_SHADOW_SANDBOX_PORT ??= "3032";
process.env.FLOOR_SHADOW_SANDBOX_STAFF = "true";

await import("./floor-shadow-local-sandbox.mjs");
