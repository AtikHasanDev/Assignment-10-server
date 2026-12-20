import assert from "node:assert/strict";
import { once } from "node:events";
import { randomBytes } from "node:crypto";
import test from "node:test";
import { Types } from "mongoose";
import { MongoMemoryServer } from "mongodb-memory-server-core";
import { createApp } from "../src/app.js";
import { connectDatabase, disconnectDatabase } from "../src/config/database.js";
import { Crop } from "../src/modules/crop/crop.model.js";
import { User } from "../src/modules/user/user.model.js";

test("crop API permissions, validation and lifecycle", async t => {
  const mongo = await MongoMemoryServer.create({ binary: { version: "8.0.12" } });
  t.after(async () => { await disconnectDatabase(); await mongo.stop(); });
  await connectDatabase(mongo.getUri("crop_test"));
  await Promise.all([Crop.init(), User.init()]);
  const origin = "http://localhost:3000";
  const app = createApp(origin, {
    BETTER_AUTH_URL: "http://localhost:5000",
    BETTER_AUTH_SECRET: randomBytes(48).toString("hex"),
    JWT_SECRET: randomBytes(48).toString("hex"),
    GOOGLE_CLIENT_ID: "test.apps.googleusercontent.com",
    GOOGLE_CLIENT_SECRET: "test-only",
  });
  const server = app.listen(0, "127.0.0.1");
  t.after(() => server.close());
  await once(server, "listening");
  const address = server.address();
  assert.ok(address && typeof address !== "string");
  const base = "http://127.0.0.1:" + address.port + "/api";
  const headers = { origin, "Content-Type": "application/json" };
  const email = "crops@example.com";
  const signup = await fetch(base + "/auth/sign-up/email", {
    headers, method: "POST", body: JSON.stringify({
      email, name: "Crop tester", password: "TestPass1", role: "user",
      phone: "01700000000", district: "Dhaka",
    }),
  });
  assert.equal(signup.status, 200);
  const cookie = signup.headers.getSetCookie().map(c => c.split(";")[0]).join("; ");
  const session = await fetch(base + "/auth/token", { headers: { cookie } });
  assert.equal(session.status, 200);
  const { token } = await session.json();
  const request = (method: string, path: string, body?: object, authorized = true) =>
    fetch(base + path, {
      method, headers: authorized ? { ...headers, authorization: "Bearer " + token } : headers,
      body: JSON.stringify(body),
    });
  const crop = {
    name: "Himsagar Mango", category: "Fruit", image: "https://example.com/mango.png",
    season: "May to July", description: "A sweet mango.",
  };
  const missing = "/crops/" + new Types.ObjectId();

  await t.test("public reads and restricted management", async () => {
    assert.deepEqual(await (await fetch(base + "/crops")).json(), []);
    for (const [method, path] of [["GET", "/admin/crops"], ["POST", "/crops"],
      ["PATCH", missing], ["DELETE", missing]]) {
      assert.equal((await request(method, path, undefined, false)).status, 401);
      assert.equal((await request(method, path)).status, 403);
    }
    await User.updateOne({ email }, { role: "operator", isVerified: true });
    assert.equal((await request("POST", "/crops", crop)).status, 403);
    await User.updateOne({ email }, { role: "admin" });
  });

  await t.test("invalid fields, unknown ids and malformed updates", async () => {
    for (const invalid of [{ category: "Other" }, { name: " " }, { image: "bad" },
      { isActive: "false" }, { createdAt: "yesterday" }]) {
      assert.equal((await request("POST", "/crops", { ...crop, ...invalid })).status, 400);
    }
    assert.equal((await request("PATCH", missing, {})).status, 400);
    assert.equal((await request("PATCH", missing, { isActive: false })).status, 404);
    assert.equal((await request("DELETE", missing)).status, 404);
    assert.equal((await fetch(base + "/crops/invalid")).status, 400);
  });

  await t.test("concurrent duplicate names and active defaults", async () => {
    const pair = await Promise.all([crop.name, "  himsagar   MANGO "].map(name =>
      request("POST", "/crops", { ...crop, name })));
    assert.deepEqual(pair.map(r => r.status).sort(), [201, 409]);
    const [created] = await (await fetch(base + "/crops")).json();
    assert.equal(created.isActive, true);
    assert.ok(created.createdAt);
    assert.equal((await fetch(base + "/crops/" + created._id)).status, 200);
  });

  const first = await Crop.findOne().orFail();
  const item = "/crops/" + first.id;
  await t.test("deactivation, reactivation, duplicate rename and unused deletion", async () => {
    const changed = await request("PATCH", item, { isActive: false, season: "June" });
    assert.equal((await changed.json()).season, "June");
    assert.equal((await fetch(base + item)).status, 404);
    assert.deepEqual(await (await fetch(base + "/crops?includeInactive=true")).json(), []);
    assert.equal((await (await request("GET", "/admin/crops")).json())[0].isActive, false);
    assert.equal((await request("PATCH", item, { isActive: true })).status, 200);
    const other = await request("POST", "/crops", { ...crop, name: "Lychee" });
    const otherPath = "/crops/" + (await other.json())._id;
    assert.equal((await request("PATCH", otherPath, { name: crop.name })).status, 409);
    assert.equal((await request("DELETE", otherPath)).status, 204);
    assert.equal((await fetch(base + otherPath)).status, 404);
  });

  await t.test("any linked batch prevents deletion but allows deactivation", async () => {
    await Crop.db.collection("batches").insertOne({ cropId: first._id, status: "cancelled" });
    assert.equal((await request("DELETE", item)).status, 409);
    assert.equal((await request("PATCH", item, { isActive: false })).status, 200);
    assert.equal((await request("DELETE", item)).status, 409);
    assert.equal(await Crop.countDocuments(), 1);
  });
});
