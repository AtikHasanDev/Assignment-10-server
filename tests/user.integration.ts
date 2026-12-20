import assert from "node:assert/strict";
import { once } from "node:events";
import { randomBytes } from "node:crypto";
import test from "node:test";
import express from "express";
import sharp from "sharp";
import { MongoMemoryServer } from "mongodb-memory-server-core";
import { createApp } from "../src/app.js";
import { connectDatabase, disconnectDatabase } from "../src/config/database.js";
import { User } from "../src/modules/user/user.model.js";
import { verifyToken, verifyVerifiedOperator } from "../src/middlewares/auth.js";
import { errorHandler } from "../src/middlewares/error-handler.js";

test("admin users, operator permissions and private profiles", async t => {
  const mongo = await MongoMemoryServer.create({ binary: { version: "8.0.12" } });
  t.after(async () => { await disconnectDatabase(); await mongo.stop(); });
  await connectDatabase(mongo.getUri("users_test"));
  await User.init();
  const origin = "http://localhost:3000";
  const secret = randomBytes(48).toString("hex");
  const app = express();
  app.get("/api/verified", verifyToken(new TextEncoder().encode(secret)), verifyVerifiedOperator,
    (_req, res) => res.sendStatus(200));
  app.use(errorHandler);
  app.use(createApp(origin, {
    BETTER_AUTH_URL: "http://localhost:5000",
    BETTER_AUTH_SECRET: randomBytes(48).toString("hex"),
    JWT_SECRET: secret, GOOGLE_CLIENT_ID: "test", GOOGLE_CLIENT_SECRET: "test", IMGBB_API_KEY: "fake",
  }));
  const server = app.listen(0, "127.0.0.1");
  t.after(() => server.close());
  await once(server, "listening");
  const address = server.address();
  assert.ok(address && typeof address !== "string");
  const base = "http://127.0.0.1:" + address.port + "/api";
  async function account(name: string, role = "user") {
    const email = name + "@example.com";
    const response = await fetch(base + "/auth/sign-up/email", {
      method: "POST", headers: { origin, "Content-Type": "application/json" },
      body: JSON.stringify({ email, name, role, farmName: "Mango Farm", password: "Farm12",
        phone: "01700000000", district: "Dhaka" }),
    });
    assert.equal(response.status, 200);
    const cookie = response.headers.getSetCookie().map(c => c.split(";")[0]).join("; ");
    const session = (path: string) => fetch(base + "/auth/" + path, { headers: { cookie } });
    const { token } = await (await session("token")).json();
    const { user } = await response.json();
    return { id: user.id, token, session, email };
  }
  const buyer = await account("buyer");
  const operator = await account("farmer", "operator");
  const admin = await account("manager");
  await User.updateOne({ email: admin.email }, { role: "admin" });

  function request(token: string, path: string, data?: object) {
    const headers = new Headers({ authorization: "Bearer " + token });
    if (data && !(data instanceof FormData)) headers.set("Content-Type", "application/json");
    return fetch(base + path, { headers, method: data ? "PATCH" : "GET",
      body: data instanceof FormData ? data : JSON.stringify(data) });
  }
  const users = "/admin/users";
  const verify = (id: string) => users + "/" + id + "/verify";
  const change = { isVerified: true };
  await t.test("only admins can list, filter and verify", async () => {
    assert.equal((await fetch(base + "/profile")).status, 401);
    assert.equal((await fetch(base + users)).status, 401);
    for (const { token } of [buyer, operator]) {
      assert.equal((await request(token, users)).status, 403);
      assert.equal((await request(token, verify(operator.id), change)).status, 403);
    }
    const all = await (await request(admin.token, users)).json();
    assert.equal(all.length, 3);
    assert.equal("phone" in all[0], false);
    assert.equal("address" in all[0], false);
    const filtered = await (await request(admin.token, users + "?role=operator")).json();
    assert.deepEqual(filtered.map((u: { _id: string }) => u._id), [operator.id]);
    assert.equal((await request(admin.token, users + "?role=invalid")).status, 400);
    for (const id of [buyer.id, admin.id]) {
      assert.equal((await request(admin.token, verify(id), change)).status, 404);
    }
    assert.equal((await request(admin.token, verify(operator.id), { isVerified: "false" })).status, 400);
  });
  await t.test("verification changes apply immediately to an existing JWT", async () => {
    for (const isVerified of [true, true, false]) {
      const response = await request(admin.token, verify(operator.id), { isVerified });
      assert.equal(response.status, 200);
      assert.equal((await response.json()).isVerified, isVerified);
      assert.equal((await request(operator.token, "/verified")).status, isVerified ? 200 : 403);
      assert.equal((await (await operator.session("get-session")).json()).user.isVerified, isVerified);
    }
  });
  await t.test("updates are owner-scoped and reject protected fields", async () => {
    for (const data of [{}, change, { email: admin.email }, { role: "admin" }, { _id: admin.id },
      { district: "Unknown" }, { phone: "abc" }, { name: " " }, { image: "javascript:bad" }]) {
      assert.equal((await request(buyer.token, "/profile", data)).status, 400);
    }
    assert.equal((await request(buyer.token, "/profile", { farmName: "Farm" })).status, 403);
    const profile = { name: "Farmer", phone: "01800000000", district: "Rajshahi",
      address: "Village Road", farmName: "River Farm" };
    const updated = await request(operator.token, "/profile", profile);
    assert.equal(updated.status, 200);
    const result = await (await request(operator.token, "/profile")).json();
    for (const [field, value] of Object.entries(profile)) assert.equal(result[field], value);
    assert.equal((await (await request(buyer.token, "/profile")).json()).name, "buyer");
    assert.equal((await (await operator.session("get-session")).json()).user.name, "Farmer");
  });
  await t.test("invalid images and upstream errors never overwrite profile data", async t => {
    const original = globalThis.fetch;
    let success = false;
    let uploads = 0;
    t.mock.method(globalThis, "fetch", async (url: string, init: RequestInit) => {
      if (url !== "https://api.imgbb.com/1/upload") return original(url, init);
      uploads++;
      const body = init.body as FormData;
      assert.equal(body.get("key"), "fake");
      const meta = await sharp(Buffer.from(String(body.get("image")), "base64")).metadata();
      assert.equal(meta.format, "jpeg");
      return success ? Response.json({ success: true, data: { url: "https://i.ibb.co/test.jpg" } })
        : new Response(null, { status: 503 });
    });
    const upload = (bytes: Uint8Array) => {
      const form = new FormData();
      form.set("image", new Blob([Uint8Array.from(bytes)], { type: "image/png" }), "photo.png");
      form.set("name", "Updated");
      return request(buyer.token, "/profile", form);
    };
    assert.equal((await upload(Buffer.from("invalid"))).status, 400);
    assert.equal((await upload(Buffer.alloc(5 * 1024 * 1024 + 1))).status, 413);
    assert.equal(uploads, 0);
    const photo = await sharp({ create: { width: 8, height: 8, channels: 3, background: "green" } }).png().toBuffer();
    assert.equal((await upload(photo)).status, 502);
    assert.equal((await (await request(buyer.token, "/profile")).json()).name, "buyer");
    success = true;
    assert.equal((await upload(photo)).status, 200);
    const user = (await (await buyer.session("get-session")).json()).user;
    assert.equal(user.image, "https://i.ibb.co/test.jpg");
    assert.equal(user.name, "Updated");
  });
});
