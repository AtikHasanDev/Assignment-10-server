import assert from "node:assert/strict";
import { once } from "node:events";
import { randomBytes } from "node:crypto";
import test from "node:test";
import { MongoMemoryServer } from "mongodb-memory-server-core";
import { createApp } from "../src/app.js";
import { readAuthEnv } from "../src/config/auth.js";
import { connectDatabase, disconnectDatabase } from "../src/config/database.js";
import { User } from "../src/modules/user/user.model.js";
import { districts } from "../src/modules/auth/auth.validation.js";
import { verifyToken, verifyUser, verifyAdmin, verifyOperator, verifyVerifiedOperator } from "../src/middlewares/auth.js";
import { errorHandler } from "../src/middlewares/error-handler.js";
import express from "express";

test("registration, session exchange, live permissions and logout", async t => {
  const mongo = await MongoMemoryServer.create({ binary: { version: "8.0.12" } });
  t.after(async () => { await disconnectDatabase(); await mongo.stop(); });
  await connectDatabase(mongo.getUri("auth_test"));
  await User.init();
  const origin = "http://localhost:3000";
  const config = readAuthEnv({
    BETTER_AUTH_URL: "http://localhost:5000",
    BETTER_AUTH_SECRET: randomBytes(48).toString("hex"),
    JWT_SECRET: randomBytes(48).toString("hex"),
    GOOGLE_CLIENT_ID: "test.apps.googleusercontent.com",
    GOOGLE_CLIENT_SECRET: "fake-secret",
  });
  const app = express();
  const tokenCheck = verifyToken(new TextEncoder().encode(config.JWT_SECRET));
  for (const [name, guard] of Object.entries({
    buyer: verifyUser, admin: verifyAdmin, operator: verifyOperator, verified: verifyVerifiedOperator,
  })) {
    app.get("/" + name, tokenCheck, guard, (_req, res) => res.sendStatus(200));
  }
  app.use(errorHandler);
  app.use(createApp(origin, config));
  const server = app.listen(0, "127.0.0.1");
  t.after(() => server.close());
  await once(server, "listening");
  const address = server.address();
  assert.ok(address && typeof address !== "string");
  const base = "http://127.0.0.1:" + address.port;
  const url = base + "/api/auth/";
  const post = (path: string, body: object, cookie = "") => fetch(url + path, {
    method: "POST", headers: { origin, cookie, "Content-Type": "application/json" },
    body: JSON.stringify(body), redirect: "manual",
  });
  const account = {
    email: "farm@example.com", password: "Farm12", name: "Farmer", district: "Dhaka",
    phone: "01700000000", role: "operator", farmName: "Farm", isVerified: true,
  };
  const signup = (data: object) => post("sign-up/email", { ...account, ...data });
  assert.equal(new Set(districts).size, 64);
  for (const invalid of [{ password: "lowercase" }, { farmName: "" }, { district: "Unknown" }]) {
    assert.equal((await signup(invalid)).status, 400);
  }
  const created = await signup({});
  assert.equal(created.status, 200, created.ok ? "" : await created.text());
  const operator = await User.findOne({ email: account.email }).lean();
  assert.equal(operator?.role, "operator");
  assert.equal(operator.isVerified, false);
  assert.equal(operator.farmName, "Farm");
  const buyer = await signup({ role: "admin", email: "buyer@example.com" });
  assert.equal(buyer.status, 200);
  assert.equal((await buyer.json()).user.role, "user");
  assert.equal((await post("sign-in/email", { email: account.email, password: "Wrong123" })).status, 401);
  const login = await post("sign-in/email", { email: account.email, password: account.password });
  assert.equal(login.status, 200);
  const cookie = login.headers.getSetCookie().map(c => c.split(";")[0]).join("; ");
  const sessionGet = (path: string) => fetch(url + path, { headers: { cookie } });
  assert.equal((await (await sessionGet("get-session")).json()).user.role, "operator");
  assert.equal((await fetch(url + "token")).status, 401);
  const { token } = await (await sessionGet("token")).json();
  const access = (path: string, jwt = token) => fetch(base + "/" + path, {
    headers: { authorization: "Bearer " + jwt },
  }).then(r => r.status);
  assert.equal(await access("api/auth/me", "invalid"), 401);
  assert.equal(await access("api/auth/me"), 200);
  assert.equal(await access("operator"), 200);
  const buyerCookie = buyer.headers.getSetCookie().map(c => c.split(";")[0]).join("; ");
  const buyerToken = await (await fetch(url + "token", { headers: { cookie: buyerCookie } })).json();
  assert.equal(await access("buyer", buyerToken.token), 200);
  assert.equal(await access("operator", buyerToken.token), 403);
  assert.equal(await access("admin", buyerToken.token), 403);
  await User.updateOne({ email: "buyer@example.com" }, { role: "admin" });
  assert.equal(await access("admin", buyerToken.token), 200);
  assert.equal(await access("buyer", buyerToken.token), 403);
  assert.equal(await access("buyer"), 403);
  assert.equal(await access("admin"), 403);
  assert.equal(await access("verified"), 403);
  await post("update-user", { role: "admin", isVerified: true }, cookie);
  assert.equal(await access("verified"), 403);
  await User.updateOne({ email: account.email }, { isVerified: true });
  assert.equal(await access("verified"), 200);
  assert.equal((await post("sign-out", {}, cookie)).status, 200);
  assert.equal(await access("operator"), 401);
  const google = await post("sign-in/social", { provider: "google", callbackURL: origin, disableRedirect: true });
  assert.equal(google.status, 200);
  const redirect = new URL((await google.json()).url);
  assert.equal(redirect.hostname, "accounts.google.com");
  assert.equal(redirect.searchParams.get("redirect_uri"), config.BETTER_AUTH_URL + "/api/auth/callback/google");
});
