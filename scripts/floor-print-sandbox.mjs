#!/usr/bin/env node
// Keep the already-running Phase 2 sandbox on 3031 untouched.
process.env.FLOOR_SHADOW_SANDBOX_PORT ??= "3032";
await import("./floor-shadow-local-sandbox.mjs");
