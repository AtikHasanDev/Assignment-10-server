import { readAuthEnv } from "../src/config/auth.js";
import { gateway } from "../src/modules/payment/sandbox.js";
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

test("sandbox configuration requires credentials and an HTTPS callback origin", () => {
  const env = {
    BETTER_AUTH_URL: "http://localhost:5000", BETTER_AUTH_SECRET: "a".repeat(48),
    JWT_SECRET: "b".repeat(48), GOOGLE_CLIENT_ID: "test", GOOGLE_CLIENT_SECRET: "test",
    SSLCOMMERZ_STORE_ID: "test", SSLCOMMERZ_STORE_PASSWORD: "test",
  };
  assert.throws(() => gateway(readAuthEnv(env)), /not configured/);
  for (const url of ["http://example.com", "https://localhost", "https://example.com/api", "https://example.com/?a=b"]) {
    assert.throws(() => readAuthEnv({ ...env, PAYMENT_SERVER_URL: url }), /PAYMENT_SERVER_URL/);
  }
  const config = readAuthEnv({ ...env, PAYMENT_SERVER_URL: "https://api.example.com/" });
  assert.equal(config.PAYMENT_SERVER_URL, "https://api.example.com");
  assert.throws(() => gateway({ ...config, SSLCOMMERZ_STORE_PASSWORD: "" }), /not configured/);
  assert.throws(() => gateway({ ...config, SSLCOMMERZ_STORE_ID: "" }), /not configured/);
  assert.equal(typeof gateway(config).start, "function");
});
