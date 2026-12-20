import assert from "node:assert/strict";
import { once } from "node:events";
import mongoose from "mongoose";
import test from "node:test";
import { MongoMemoryServer } from "mongodb-memory-server-core";
import { createApp } from "../src/app.js";
import { connectDatabase, disconnectDatabase } from "../src/config/database.js";
import { readEnv } from "../src/config/env.js";

test("readiness follows the MongoDB connection lifecycle", async () => {
  const mongo = await MongoMemoryServer.create({ binary: { version: "8.0.12" } });
  const server = createApp("http://localhost:3000").listen(0, "127.0.0.1");
  try {
    await once(server, "listening");
    const address = server.address();
    assert.ok(address && typeof address !== "string");
    const check = () => fetch(`http://127.0.0.1:${address.port}/api/health/ready`);
    assert.equal((await check()).status, 503);
    const env = readEnv({ MONGODB_URI: mongo.getUri("krishihaat_test") });
    await connectDatabase(env.MONGODB_URI);
    assert.equal((await check()).status, 200);
    const crops = mongoose.connection.collection("crops");
    const { insertedId } = await crops.insertOne({ name: "Himsagar Mango" });
    assert.equal((await crops.findOne({ _id: insertedId }))?.name, "Himsagar Mango");
    await disconnectDatabase();
    assert.equal((await check()).status, 503);
  } finally {
    server.close();
    await disconnectDatabase();
    await mongo.stop();
  }
});
