import assert from "node:assert/strict";
import { once } from "node:events";
import { randomBytes } from "node:crypto";
import test from "node:test";
import { Types } from "mongoose";
import { MongoMemoryServer } from "mongodb-memory-server-core";
import { createApp } from "../src/app.js";
import { connectDatabase, disconnectDatabase } from "../src/config/database.js";
import { Batch } from "../src/modules/batch/batch.model.js";

test("public harvest catalogue", async t => {
  const mongo = await MongoMemoryServer.create({ binary: { version: "8.0.12" } });
  t.after(async () => { await disconnectDatabase(); await mongo.stop(); });
  await connectDatabase(mongo.getUri("catalogue_test"));
  await Batch.init();
  const app = createApp("http://localhost:3000", {
    BETTER_AUTH_URL: "http://localhost:5000",
    BETTER_AUTH_SECRET: randomBytes(48).toString("hex"),
    JWT_SECRET: randomBytes(48).toString("hex"),
    GOOGLE_CLIENT_ID: "test", GOOGLE_CLIENT_SECRET: "test",
  });
  const server = app.listen(0, "127.0.0.1");
  t.after(() => server.close());
  await once(server, "listening");
  const address = server.address();
  assert.ok(address && typeof address !== "string");
  const url = "http://127.0.0.1:" + address.port + "/api/batches";
  async function list(query = "") {
    const response = await fetch(url + "?" + query);
    assert.equal(response.status, 200);
    return response.json();
  }
  const fruit = new Types.ObjectId();
  const grain = new Types.ObjectId();
  const rows = Array.from({ length: 22 }, (_, i) => ({
    cropId: i < 16 ? fruit : grain,
    title: i === 0 ? "Early [A]+ harvest" : "Harvest " + i,
    cropName: i < 16 ? "Himsagar Mango" : "Aromatic Rice",
    category: i < 16 ? "Fruit" : "Rice & Grain",
    district: i % 2 ? "Dhaka" : "Rajshahi",
    operatorName: "Farmer", operatorEmail: "farmer@example.com", farmName: "Farm",
    description: "Fresh", image: "https://example.com/image.png",
    pricePerKg: i < 12 ? 50 : 100 + i, minOrderKg: 1, deliveryCharge: 10,
    availableKg: i === 18 ? 0 : 100, totalKg: 100,
    harvestDate: new Date(Date.UTC(2099, 5, i + 1)),
    createdAt: new Date(Date.UTC(2026, 1, i + 1)),
    status: i < 19 ? "open" : ["dispatched", "delivered", "cancelled"][i - 19],
  }));
  await Batch.insertMany(rows);

  await t.test("nine per page, open only, sold out visible, no email exposure", async () => {
    const first = await list();
    assert.equal(first.total, 19);
    assert.equal(first.totalPages, 3);
    assert.equal(first.page, 1);
    assert.equal(first.batches.length, 9);
    assert.equal(first.batches[0].availableKg, 0);
    assert.equal(first.batches[0].title, "Harvest 18");
    assert.equal("operatorEmail" in first.batches[0], false);
    assert.equal((await list("page=3")).batches.length, 1);
    assert.deepEqual(await list("page=4"), { batches: [], total: 19, page: 4, totalPages: 3 });
  });

  await t.test("literal title and crop searches combine with both filters", async () => {
    assert.equal((await list("search=" + encodeURIComponent("[A]+"))).total, 1);
    assert.equal((await list("search=.*")).total, 0);
    assert.equal((await list("search=EARLY")).total, 1);
    assert.equal((await list("search=mAngO")).total, 16);
    assert.equal((await list("category=Rice%20%26%20Grain")).total, 3);
    const page = await list("search=%20mango%20&category=Fruit&district=Dhaka&sort=price-desc&limit=3&page=2");
    assert.equal(page.total, 8);
    assert.equal(page.totalPages, 3);
    assert.equal(page.page, 2);
    assert.equal(page.batches.length, 3);
    for (const batch of page.batches) {
      assert.equal(batch.district, "Dhaka");
      assert.equal(batch.category, "Fruit");
    }
    assert.deepEqual(await list("search=rice&category=Fruit"), { batches: [], total: 0, page: 1, totalPages: 0 });
  });

  await t.test("price ties keep stable pages and earliest harvest comes first", async () => {
    const pages = await Promise.all([1, 2, 3].map(page => list("sort=price-asc&page=" + page)));
    const results = pages.flatMap(p => p.batches);
    assert.equal(new Set(results.map(row => row._id)).size, 19);
    const prices = results.map(row => row.pricePerKg);
    assert.deepEqual(prices, [...prices].sort((a, b) => a - b));
    assert.deepEqual((await list("sort=price-desc")).batches.map((b: { pricePerKg: number }) => b.pricePerKg),
      prices.reverse().slice(0, 9));
    assert.equal((await list("sort=harvest-asc&district=Dhaka")).batches[0].title, "Harvest 1");
  });

  await t.test("invalid, repeated and unsupported parameters return 400", async () => {
    for (const query of ["page=0", "page=-1", "page=1.2", "page=9007199254740991",
      "limit=10", "limit=0", "sort=bad", "category=X", "district=Unknown", "search=x&search=y",
      "status=cancelled", "search=" + "x".repeat(161)]) {
      assert.equal((await fetch(url + "?" + query)).status, 400, query);
    }
  });
});
