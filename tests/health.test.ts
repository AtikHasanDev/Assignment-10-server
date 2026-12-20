import assert from "node:assert/strict";
import { once } from "node:events";
import test from "node:test";
import { createApp } from "../src/app.js";

test("API responds to health checks and returns JSON for missing routes", async (t) => {
  const origin = "http://localhost:3000";
  const server = createApp(origin).listen(0, "127.0.0.1");
  t.after(() => server.close());
  await once(server, "listening");
  const address = server.address();
  assert.ok(address && typeof address !== "string");
  const base = `http://127.0.0.1:${address.port}`;
  const health = await fetch(base + "/api/health", { headers: { origin } });
  assert.equal(health.status, 200);
  assert.equal(health.headers.get("access-control-allow-origin"), origin);
  assert.deepEqual(await health.json(), { service: "krishihaat-server", status: "ok" });

  const invalid = await fetch(base + "/api/health", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: "{invalid",
  });
  assert.equal(invalid.status, 400);
  assert.deepEqual(await invalid.json(), { message: "Invalid JSON" });
  const missing = await fetch(base + "/missing");
  assert.equal(missing.status, 404);
  assert.deepEqual(await missing.json(), { message: "Route not found" });
});
