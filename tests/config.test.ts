import assert from "node:assert/strict";
import test from "node:test";
import { readEnv } from "../src/config/env.js";

test("defaults and normalizes the allowed origin", () => {
  const env = readEnv({ MONGODB_URI: "mongodb://localhost/db", CLIENT_URL: "https://example.org/" });
  assert.equal(env.PORT, 5000);
  assert.equal(env.CLIENT_URL, "https://example.org");
});

test("invalid configuration reports fields without values", () => {
  assert.throws(() => readEnv({ PORT: "65536", CLIENT_URL: "bad", MONGODB_URI: "secret" }),
    { message: "Check environment settings: PORT, CLIENT_URL, MONGODB_URI" });
  assert.throws(() => readEnv({}), /MONGODB_URI/);
});
