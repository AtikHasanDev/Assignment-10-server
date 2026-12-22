import { Order } from "../src/modules/order/order.model.js";
import { Payment } from "../src/modules/payment/payment.model.js";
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

test("order and sandbox integration", async t => {
  const mongo = await MongoMemoryReplSet.create({ replSet: { count: 1 }, binary: { version: "8.0.12" } });
  t.after(async () => { await disconnectDatabase(); await mongo.stop(); });
  await connectDatabase(mongo.getUri("order_test"));
  await Promise.all([User.init(), Batch.init(), Crop.init()]);
  const origin = "http://localhost:3000";
  const secret = randomBytes(48).toString("hex");
  const app = createApp(origin, {
    BETTER_AUTH_URL: "http://localhost:5000",
    BETTER_AUTH_SECRET: randomBytes(48).toString("hex"),
    SSLCOMMERZ_STORE_ID: "test", SSLCOMMERZ_STORE_PASSWORD: "test", PAYMENT_SERVER_URL: "https://api.example.com",
    JWT_SECRET: secret, GOOGLE_CLIENT_ID: "test", GOOGLE_CLIENT_SECRET: "test", IMGBB_API_KEY: "fake",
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
  await Promise.all([Order.init(), Payment.init()]);
  const batch = await Batch.create({
    cropId: crop._id, cropName: crop.name, category: crop.category, title: "Summer mangoes",
    description: "Fresh", image: crop.image, district: "Rajshahi", harvestDate: new Date("2099-06-01"),
    totalKg: 5, availableKg: 5, minOrderKg: 2, pricePerKg: 120.50, deliveryCharge: 60,
    operatorEmail: operator.email, operatorName: "Farmer", farmName: "Mango Farm",
  });
  const input = { batchId: batch.id, quantityKg: 5, buyerPhone: "01700000000",
    deliveryDistrict: "Dhaka", deliveryPostcode: "1207", deliveryAddress: "Test road" };
  const place = (changes = {}, token = buyer.token) => api(token, "POST", "/orders", { ...input, ...changes });
  const original = globalThis.fetch;
  const sessions = new Map<string, URLSearchParams>();
  let mismatch = false;
  globalThis.fetch = async (resource, options) => {
    const url = new URL(String(resource));
    if (url.hostname === "127.0.0.1") return original(resource, options);
    assert.equal(url.origin, "https://sandbox.sslcommerz.com");
    if (url.pathname === "/gwprocess/v4/api.php") {
      const fields = new URLSearchParams(String(options?.body));
      assert.equal(fields.get("ship_postcode"), input.deliveryPostcode);
      assert.equal(fields.get("cus_postcode"), input.deliveryPostcode);
      sessions.set(fields.get("tran_id")!, fields);
      return Response.json({ status: "SUCCESS", GatewayPageURL: url.origin + "/checkout" });
    }
    assert.equal(url.pathname, "/validator/api/validationserverAPI.php");
    const id = url.searchParams.get("val_id")!;
    return Response.json({ status: "VALID", val_id: id, tran_id: id.slice(1), currency: "BDT",
      amount: mismatch ? "1.00" : "662.50", card_type: "TEST" });
  };
  t.after(() => { globalThis.fetch = original; });
  const callback = (id: string, event: string) => {
    const path = new URL(sessions.get(id)!.get(event + "_url")!);
    assert.equal(path.origin, "https://api.example.com");
    return fetch(base + "/payment/" + event + path.search, { method: "POST", redirect: "manual",
      body: new URLSearchParams({ tran_id: id, val_id: "v" + id }) });
  };
  async function checkout() {
    const response = await place();
    assert.equal(response.status, 201);
    const result = await response.json();
    assert.equal(result.totalAmount, 662.50);
    assert.equal(sessions.get(result.tranId)?.get("total_amount"), "662.50");
    assert.equal(result.callbackKey, undefined);
    return result.tranId as string;
  }

  await t.test("buyer-only requests reject invented amounts, identity and invalid kg", async () => {
    assert.equal((await place({}, operator.token)).status, 403);
    assert.equal((await place({}, admin.token)).status, 403);
    assert.equal((await place({ totalAmount: 1 })).status, 400);
    assert.equal((await place({ buyerEmail: other.email })).status, 400);
    assert.equal((await place({ quantityKg: 2.5 })).status, 400);
    for (const deliveryPostcode of [undefined, "123", "100x", "12345"]) {
      assert.equal((await place({ deliveryPostcode })).status, 400);
    }
    for (const quantityKg of [1, 6]) assert.equal((await place({ quantityKg })).status, 409);
    assert.equal(await Order.countDocuments(), 0);
  });
  await t.test("cancel and failure are recorded once with no inventory changes", async () => {
    for (const event of ["cancel", "fail"]) {
      const id = await checkout();
      assert.equal((await api(buyer.token, "POST", "/payment/" + event, { tran_id: id })).status, 403);
      assert.equal((await callback(id, event)).status, 303);
      assert.equal((await callback(id, event)).status, 303);
      assert.equal(await Payment.countDocuments({ tranId: id }), 1);
      const failed = await Order.findOne({ tranId: id }).orFail();
      assert.equal(failed.status, "failed");
      assert.equal(failed.paymentIssue, event === "cancel" ? "cancelled" : "failed");
    }
    assert.equal((await Batch.findById(batch.id))?.availableKg, 5);
  });
  await t.test("verified payments are idempotent and cannot oversell", async () => {
    const a = await checkout(), b = await checkout();
    assert.equal((await api(buyer.token, "POST", "/payment/success", { tran_id: a })).status, 400);
    mismatch = true;
    assert.equal((await callback(a, "success")).status, 502);
    assert.equal((await Batch.findById(batch.id))?.availableKg, 5);
    mismatch = false;
    const responses = await Promise.all([callback(a, "success"), callback(b, "success")]);
    assert.deepEqual(responses.map(r => r.status), [303, 303]);
    for (const [i, result] of responses.entries()) {
      assert.equal(result.headers.get("location"), origin + "/payment/success?tranId=" + [a, b][i]);
    }
    assert.equal((await callback(a, "ipn")).status, 200);
    assert.equal(await Payment.countDocuments({ status: "VALID" }), 2);
    assert.equal(await Order.countDocuments({ paymentStatus: "paid" }), 1);
    assert.equal(await Order.countDocuments({ paymentStatus: "refund_pending" }), 1);
    assert.equal((await Batch.findById(batch.id))?.availableKg, 0);
    assert.equal((await place()).status, 409);
    const orders = await (await api(buyer.token, "GET", "/orders")).json();
    assert.equal(orders.length, 4);
    const refund = orders.find((order: { paymentStatus: string }) => order.paymentStatus === "refund_pending");
    const detail = await (await api(buyer.token, "GET", "/orders/" + refund.tranId)).json();
    assert.equal(detail.paymentIssue, "sold_out");
    assert.equal(detail.status, "cancelled");
    assert.equal(detail.paymentStatus, "refund_pending");
    assert.equal(orders[0].callbackKey, undefined);
    assert.equal((await (await api(other.token, "GET", "/operator/orders")).json()).length, 0);
    const stranger = await account("stranger");
    assert.equal((await api(stranger.token, "GET", "/orders/" + a)).status, 404);
  });
  await t.test("dashboard analytics enforce roles and separate gross receipts from fulfilled sales", async () => {
    const stats = async (token: string, role: string) => {
      const response = await api(token, "GET", "/" + role + "/stats");
      assert.equal(response.status, 200);
      return response.json();
    };
    assert.equal((await fetch(base + "/admin/stats")).status, 401);
    assert.equal((await api(buyer.token, "GET", "/admin/stats")).status, 403);
    assert.equal((await api(operator.token, "GET", "/user/stats")).status, 403);
    assert.equal((await api(buyer.token, "GET", "/operator/stats")).status, 403);
    assert.deepEqual(await stats(buyer.token, "user"), {
      totalOrders: 4, activeOrders: 1, totalKgPurchased: 5, totalSpent: 662.5,
    });
    assert.deepEqual(await stats(other.token, "operator"), {
      totalBatches: 0, openBatches: 0, totalKgSold: 0, totalRevenue: 0,
    });
    await User.updateOne({ email: operator.email }, { isVerified: true });
    assert.deepEqual(await stats(operator.token, "operator"), {
      totalBatches: 1, openBatches: 1, totalKgSold: 5, totalRevenue: 1325,
    });
    const payments = await Payment.find({ status: "VALID" });
    for (const [i, payment] of payments.entries()) {
      await Payment.collection.updateOne({ _id: payment._id }, {
        $set: { createdAt: new Date(Date.UTC(2026, 0, 31, 17, 59 + i)) },
      });
    }
    assert.deepEqual(await stats(admin.token, "admin"), {
      totalUsers: 5, totalOperators: 2, pendingOperators: 1, totalBatches: 1, totalRevenue: 1325,
      monthlyRevenue: [{ month: "2026-01", revenue: 662.5 }, { month: "2026-02", revenue: 662.5 }],
    });
  });
  await t.test("assignment routes enforce role and ownership and preserve existing clients", async () => {
    const get = (token: string, path: string) => api(token, "GET", path);
    const batchPath = "/batches/" + batch.id + "/orders";
    for (const path of ["/orders/my", "/payments/my", batchPath]) {
      assert.equal((await fetch(base + path)).status, 401);
      assert.equal((await get("invalid", path)).status, 401);
      assert.equal((await get(admin.token, path)).status, 403);
    }
    const stranger = await account("visitor");
    for (const path of ["/orders", "/payments"]) {
      assert.equal((await get(operator.token, path + "/my")).status, 403);
      const mine = await (await get(buyer.token, path + "/my")).json();
      assert.equal(mine.length, 4);
      assert.deepEqual(mine, await (await get(buyer.token, path)).json());
      assert.deepEqual(await (await get(stranger.token, path + "/my")).json(), []);
    }
    assert.equal((await get(buyer.token, batchPath)).status, 403);
    assert.equal((await get(other.token, batchPath)).status, 404);
    assert.equal((await get(operator.token, "/batches/invalid/orders")).status, 400);
    const owned = await (await get(operator.token, batchPath)).json();
    assert.equal(owned.length, 4);
    assert.ok(owned.every((row: { batchId: string }) => row.batchId === batch.id));
    assert.deepEqual(owned, await (await get(operator.token, "/operator/orders?batchId=" + batch.id)).json());
    assert.equal((await get(buyer.token, "/orders/my?buyerEmail=other")).status, 400);
    assert.equal((await get(buyer.token, "/admin/payments")).status, 403);
    assert.equal((await (await get(admin.token, "/admin/payments")).json()).length, 4);
  });
  await t.test("refund reasons distinguish partial stock and closed harvests", async () => {
    for (const [availableKg, status, reason] of [[2, "open", "insufficient_stock"], [0, "cancelled", "unavailable"]] as const) {
      await Batch.updateOne({ _id: batch._id }, { status: "open", availableKg: 5 });
      const id = await checkout();
      await Batch.updateOne({ _id: batch._id }, { status, availableKg });
      assert.equal((await callback(id, "success")).status, 303);
      const order = await Order.findOne({ tranId: id }).orFail();
      assert.equal(order.paymentIssue, reason);
      assert.equal(order.paymentStatus, "refund_pending");
      assert.equal((await Batch.findById(batch.id))?.availableKg, availableKg);
    }
  });
});
