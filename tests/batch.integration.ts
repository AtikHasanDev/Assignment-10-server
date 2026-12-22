import sharp from "sharp";
import assert from "node:assert/strict";
import { once } from "node:events";
import { randomBytes } from "node:crypto";
import test from "node:test";
import { Types } from "mongoose";
import { Batch } from "../src/modules/batch/batch.model.js";
import { Crop } from "../src/modules/crop/crop.model.js";
import { MongoMemoryReplSet } from "mongodb-memory-server-core";
import { createApp } from "../src/app.js";
import { connectDatabase, disconnectDatabase } from "../src/config/database.js";
import { User } from "../src/modules/user/user.model.js";

test("harvest management", async t => {
  const mongo = await MongoMemoryReplSet.create({ replSet: { count: 1 }, binary: { version: "8.0.12" } });
  t.after(async () => { await disconnectDatabase(); await mongo.stop(); });
  await connectDatabase(mongo.getUri("batch_test"));
  await Promise.all([User.init(), Batch.init(), Crop.init()]);
  const origin = "http://localhost:3000";
  const secret = randomBytes(48).toString("hex");
  const app = createApp(origin, {
    BETTER_AUTH_URL: "http://localhost:5000",
    BETTER_AUTH_SECRET: randomBytes(48).toString("hex"),
    JWT_SECRET: secret, GOOGLE_CLIENT_ID: "test", GOOGLE_CLIENT_SECRET: "test", IMGBB_API_KEY: "fake", GEMINI_API_KEY: "test-key",
  });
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

  const other = await account("other", "operator");
  const api = (token: string, method: string, path: string, data?: object) =>
    fetch(base + path, {
      method, headers: { authorization: "Bearer " + token, "content-type": "application/json" },
      body: JSON.stringify(data),
    });
  const cropData = { name: "Mango", category: "Fruit", season: "June",
    description: "Test fruit", image: "https://example.com/mango.jpg" };
  const crop = await Crop.create(cropData);
  const valid = {
    cropId: crop.id, title: "Summer mangoes", description: "Fresh", image: crop.image,
    district: "Rajshahi", harvestDate: "2099-06-01", totalKg: 100, minOrderKg: 5,
    pricePerKg: 120.50, deliveryCharge: 60,
  };
  const create = (changes = {}, token = operator.token) =>
    api(token, "POST", "/batches", { ...valid, ...changes });

  await t.test("batch images require verification, validate bytes and leave the profile alone", async t => {
    const url = base + "/operator/batch-image";
    const headers = { authorization: "Bearer " + operator.token };
    assert.equal((await fetch(url, { method: "POST", headers })).status, 403);
    await User.updateOne({ email: operator.email }, { isVerified: true });
    t.after(async () => { await User.updateOne({ email: operator.email }, { isVerified: false }); });
    const before = await User.findById(operator.id).lean();
    const request = globalThis.fetch;
    const upload = (file: Blob) => {
      const body = new FormData();
      body.set("image", file, "batch.png");
      return request(url, { method: "POST", headers, body });
    };
    t.mock.method(globalThis, "fetch", async (target: string) => {
      assert.equal(target, "https://api.imgbb.com/1/upload");
      return Response.json({ success: true, data: { url: crop.image } });
    });
    assert.equal((await upload(new Blob(["invalid"]))).status, 400);
    const png = await sharp({ create: { width: 10, height: 10, channels: 3, background: "green" } }).png().toBuffer();
    const result = await upload(new Blob([new Uint8Array(png)], { type: "image/png" }));
    assert.equal(result.status, 201);
    assert.deepEqual(await result.json(), { image: crop.image });
    assert.deepEqual(await User.findById(operator.id).lean(), before);
  });

  await t.test("Gemini writer accepts only verified operators and active crop facts", async t => {
    const path = "/ai/batch-description";
    const facts = { cropId: crop.id, district: "Rajshahi", notes: "Himsagar" };
    const draft = (token: string, body = facts) => api(token, "POST", path, body);
    assert.equal((await draft(buyer.token)).status, 403);
    assert.equal((await draft(admin.token)).status, 403);
    assert.equal((await draft(operator.token)).status, 403);
    await User.updateMany({ role: "operator" }, { isVerified: true });
    t.after(async () => { await User.updateMany({ role: "operator" }, { isVerified: false }); });
    assert.equal((await draft(operator.token, { ...facts, notes: "x".repeat(401) })).status, 400);
    await Crop.updateOne({}, { isActive: false });
    assert.equal((await draft(operator.token)).status, 404);
    await Crop.updateOne({}, { isActive: true });
    const original = globalThis.fetch;
    let calls = 0;
    t.mock.method(globalThis, "fetch", async (url: string, init: RequestInit) => {
      if (url.startsWith(base)) return original(url, init);
      calls++;
      assert.equal(new URL(url).hostname, "generativelanguage.googleapis.com");
      const payload = JSON.parse(String(init.body));
      assert.match(payload.systemInstruction.parts[0].text, /KrishiHaat/);
      assert.deepEqual(JSON.parse(payload.contents[0].parts[0].text),
        { crop: "Mango", category: "Fruit", district: "Rajshahi", notes: "Himsagar" });
      if (calls > 1) return new Response("private error", { status: 429 });
      return Response.json({ candidates: [{ finishReason: "STOP", content: { parts: [{ text: "Draft" }] } }] });
    });
    assert.deepEqual(await (await draft(operator.token)).json(), { description: "Draft" });
    assert.equal((await draft(operator.token)).status, 429);
    const limited = await draft(other.token);
    assert.equal(limited.status, 429);
    assert.doesNotMatch(await limited.text(), /private error|test-key/);
    assert.equal(calls, 2);
  });

  await t.test("only verified operators can publish active crops", async () => {
    assert.equal((await fetch(base + "/batches", { method: "POST" })).status, 401);
    for (const { token } of [buyer, admin, operator]) assert.equal((await create({}, token)).status, 403);
    await User.updateMany({ role: "operator" }, { isVerified: true });
    await Crop.updateOne({}, { isActive: false });
    assert.equal((await create()).status, 404);
    await Crop.updateOne({}, { isActive: true });
    for (const invalid of [{ totalKg: 0 }, { minOrderKg: 101 }, { pricePerKg: -10 },
      { deliveryCharge: 0 }, { totalKg: 1.5 }, { harvestDate: "2000-01-01" },
      { district: "Unknown" }, { availableKg: 1 }, { operatorEmail: other.email }, { status: "delivered" }]) {
      assert.equal((await create(invalid)).status, 400);
    }
  });

  const created = await create();
  assert.equal(created.status, 201, created.ok ? "" : await created.text());
  const batch = await created.json();
  await t.test("buyer kitchen tips use only stored crop facts", async t => {
    const endpoint = "/ai/kitchen-tips";
    const request = (token: string, body: object = { batchId: batch._id }) => api(token, "POST", endpoint, body);
    assert.equal((await fetch(base + endpoint, { method: "POST" })).status, 401);
    for (const { token } of [operator, admin]) assert.equal((await request(token)).status, 403);
    assert.equal((await request(buyer.token, { batchId: batch._id, prompt: "override" })).status, 400);
    assert.equal((await request(buyer.token, { batchId: "bad" })).status, 400);
    assert.equal((await request(buyer.token, { batchId: new Types.ObjectId() })).status, 404);
    const second = await account("secondbuyer");
    const guide = {
      storage: ["Tip one", "Tip two"],
      recipes: ["Mango lassi", "Mango salad"].map(name => ({ name, ingredients: "Mango", method: "Slice" })),
    };
    const original = globalThis.fetch;
    let calls = 0;
    t.mock.method(globalThis, "fetch", async (url: string, init: RequestInit) => {
      if (url.startsWith(base)) return original(url, init);
      const payload = JSON.parse(String(init.body));
      assert.deepEqual(JSON.parse(payload.contents[0].parts[0].text), { crop: "Mango", category: "Fruit" });
      assert.equal(payload.generationConfig.responseMimeType, "application/json");
      assert.equal(payload.generationConfig.responseSchema.properties.recipes.maxItems, 2);
      if (++calls === 1) return new Response(null, { status: 503 });
      const text = JSON.stringify(calls === 2 || calls === 4 ? guide : { recipes: [] });
      return Response.json({ candidates: [{ finishReason: "STOP", content: { parts: [{ text }] } }] });
    });
    assert.deepEqual(await (await request(buyer.token)).json(), guide);
    assert.equal((await request(buyer.token)).status, 429);
    assert.deepEqual(await (await request(second.token)).json(), guide);
    assert.equal(calls, 4);
    const third = await account("thirdbuyer");
    assert.equal((await request(third.token)).status, 502);
    assert.equal(calls, 6);
  });

  const path = "/batches/" + batch._id;
  const patch = (changes: object) => api(operator.token, "PATCH", path, changes);
  const status = (value: string, target = path) =>
    api(operator.token, "PATCH", target + "/status", { status: value });
  const batchId = new Types.ObjectId(batch._id);
  const orders = Batch.db.collection("orders");

  await t.test("server snapshots, public privacy, role and ownership boundaries", async () => {
    assert.equal(batch.operatorEmail, operator.email);
    assert.equal(batch.farmName, "Mango Farm");
    assert.equal(batch.category, "Fruit");
    assert.equal(batch.cropName, "Mango");
    assert.equal(batch.harvestDate, "2099-05-31T18:00:00.000Z");
    assert.equal(batch.availableKg, 100);
    assert.equal(batch.status, "open");
    assert.equal((await (await fetch(base + path)).json()).operatorEmail, undefined);
    assert.equal((await api(admin.token, "DELETE", "/crops/" + crop.id)).status, 409);
    assert.deepEqual(await (await api(other.token, "GET", "/operator/batches?operatorEmail=" + operator.email)).json(), []);
    assert.equal((await api(other.token, "PATCH", path, { title: "Changed" })).status, 404);
    assert.equal((await api(other.token, "DELETE", path)).status, 404);
    assert.equal((await api(other.token, "PATCH", path + "/status", { status: "cancelled" })).status, 404);
    assert.equal((await api(buyer.token, "GET", "/admin/batches")).status, 403);
    assert.equal((await patch({ availableKg: 200 })).status, 400);
    assert.equal((await patch({ minOrderKg: 101 })).status, 400);
  });

  await t.test("edits preserve sold weight and confirmed orders prevent deletion", async () => {
    await Batch.updateOne({ _id: batchId }, { availableKg: 40 });
    await orders.insertOne({ batchId, tranId: "dispatch-test", status: "confirmed", paymentStatus: "paid" });
    assert.equal((await patch({ totalKg: 59 })).status, 409);
    assert.equal((await (await patch({ totalKg: 110 })).json()).availableKg, 50);
    assert.equal((await (await patch({ totalKg: 60 })).json()).availableKg, 0);
    const { batches: [soldOut] } = await (await fetch(base + "/batches")).json();
    assert.equal(soldOut.availableKg, 0);
    assert.equal((await api(operator.token, "DELETE", path)).status, 409);
  });

  await t.test("status transitions update orders, preserve failed payments and enforce finality", async () => {
    assert.equal((await status("delivered")).status, 409);
    assert.equal((await status("dispatched")).status, 200);
    assert.equal((await orders.findOne({ batchId }))?.status, "dispatched");
    assert.equal((await patch({ title: "Late edit" })).status, 409);
    assert.equal((await status("cancelled")).status, 409);
    assert.equal((await status("delivered")).status, 200);
    assert.equal((await orders.findOne({ batchId }))?.status, "delivered");
    assert.equal((await status("dispatched")).status, 409);
    const failed = await (await create()).json();
    const id = new Types.ObjectId(failed._id);
    await orders.insertMany([{ batchId: id, tranId: "cancel-test", status: "confirmed", paymentStatus: "paid" },
      { batchId: id, tranId: "failed-test", status: "failed", paymentStatus: "unpaid" }]);
    assert.equal((await status("cancelled", "/batches/" + id)).status, 200);
    assert.equal((await orders.findOne({ batchId: id, status: "cancelled" }))?.paymentStatus, "refund_pending");
    assert.equal((await orders.findOne({ batchId: id, status: "failed" }))?.paymentStatus, "unpaid");
    assert.equal((await status("dispatched", "/batches/" + id)).status, 409);
    assert.deepEqual(await (await fetch(base + "/batches")).json(), {
      batches: [], total: 0, page: 1, totalPages: 0,
    });
    assert.equal((await (await api(admin.token, "GET", "/admin/batches?status=delivered")).json()).length, 1);
    assert.equal((await (await api(operator.token, "GET", "/operator/batches")).json()).length, 2);
  });

  await t.test("unused batches can be deleted and concurrent crop deletion cannot orphan a batch", async () => {
    const unused = await (await create()).json();
    assert.equal((await api(operator.token, "DELETE", "/batches/" + unused._id)).status, 204);
    assert.equal((await fetch(base + "/batches/" + unused._id)).status, 404);
    const fruit = await Crop.create({ ...cropData, name: "Lychee" });
    const [publish, remove] = await Promise.all([
      create({ cropId: fruit.id }), api(admin.token, "DELETE", "/crops/" + fruit.id),
    ]);
    assert.ok((publish.status === 201 && remove.status === 409) ||
      (publish.status === 404 && remove.status === 204));
  });
});
