import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { once } from "node:events";
import test from "node:test";
import { MongoMemoryReplSet } from "mongodb-memory-server-core";
import { connectDatabase, disconnectDatabase } from "../src/config/database.js";
import { createApp } from "../src/app.js";
import { emails, seed, publishImageUrls } from "../src/scripts/seed-service.js";
import { Batch } from "../src/modules/batch/batch.model.js";
import { User } from "../src/modules/user/user.model.js";
import { Crop } from "../src/modules/crop/crop.model.js";

test("demo logins, stock, images and safe reruns", async t => {
  const mongo = await MongoMemoryReplSet.create({ replSet: { count: 1 }, binary: { version: "8.0.12" } });
  t.after(async () => { await disconnectDatabase(); await mongo.stop(); });
  await connectDatabase(mongo.getUri("seed_test"));
  const origin = "http://localhost:3000";
  const app = createApp(origin, {
    BETTER_AUTH_URL: "http://localhost:5000", BETTER_AUTH_SECRET: randomBytes(48).toString("hex"),
    JWT_SECRET: randomBytes(48).toString("hex"), GOOGLE_CLIENT_ID: "test", GOOGLE_CLIENT_SECRET: "test",
  });
  const server = app.listen(0, "127.0.0.1");
  t.after(() => server.close());
  await once(server, "listening");
  const address = server.address();
  assert.ok(address && typeof address !== "string");
  const base = "http://127.0.0.1:" + address.port;
  const passwords = Object.fromEntries(emails.map(email => [email, "Kh" + randomBytes(18).toString("hex")]));
  assert.deepEqual(await seed(base, passwords), { users: 15, crops: 12, batches: 24 });
  for (const [i, email] of emails.entries()) {
    const response = await fetch(base + "/api/auth/sign-in/email", {
      method: "POST", headers: { origin, "Content-Type": "application/json" },
      body: JSON.stringify({ email, password: passwords[email] }),
    });
    assert.equal(response.status, 200);
    const { user } = await response.json();
    assert.equal(user.role, i === 0 ? "admin" : i <= 6 ? "operator" : "user");
    assert.equal(user.isVerified, i >= 1 && i <= 4);
  }
  for (const crop of await Crop.find()) {
    const image = await fetch(crop.image);
    assert.equal(image.status, 200);
    assert.equal(image.headers.get("content-type"), "image/webp");
    await image.arrayBuffer();
  }
  assert.equal(await Batch.countDocuments({ status: "open", availableKg: 0 }), 2);
  assert.equal(await Batch.countDocuments({ status: "open", harvestDate: { $gt: new Date() } }), 22);
  assert.equal(await Batch.countDocuments({ status: "delivered" }), 1);
  assert.equal(await Batch.countDocuments({ status: "dispatched" }), 1);
  const first = await Batch.findOneAndUpdate({ availableKg: { $gt: 0 } }, { availableKg: 11 }).orFail();
  await User.updateOne({ email: emails[5] }, { isVerified: true });
  assert.deepEqual(await seed(base, passwords), { users: 0, crops: 0, batches: 0 });
  assert.equal((await Batch.findById(first.id).orFail()).availableKg, 11);
  assert.equal((await User.findOne({ email: emails[5] }).orFail()).isVerified, true);
  assert.equal(await User.db.collection("account").countDocuments(), 15);
  await Batch.updateMany({}, [{ $set: { image: { $replaceOne: {
    input: "$image", find: base, replacement: "http://localhost:5000",
  } } } }], { updatePipeline: true });
  await Batch.updateOne({ _id: first._id }, { image: "https://example.com/custom.webp" });
  assert.deepEqual(await publishImageUrls("https://api.example.com"), { crops: 0, batches: 23 });
  assert.equal((await Batch.findById(first.id).orFail()).image, "https://example.com/custom.webp");
});
