import "dotenv/config";
import { randomBytes } from "node:crypto";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import mongoose from "mongoose";
import { readEnv } from "../config/env.js";
import { readAuthEnv } from "../config/auth.js";
import { connectDatabase, disconnectDatabase } from "../config/database.js";
import { emails, seed, publishImageUrls } from "./seed-service.js";
import { User } from "../modules/user/user.model.js";

async function run() {
  const env = readEnv(process.env);
  const auth = readAuthEnv(process.env);
  await connectDatabase(env.MONGODB_URI);
  if (mongoose.connection.name !== "krishihaat") throw new Error("Expected krishihaat database");
  if (process.argv.includes("--publish-images")) {
    console.log("Updated image origins", await publishImageUrls(auth.BETTER_AUTH_URL));
    return;
  }
  const file = ".env.seed.json";
  if (!existsSync(file)) {
    if (await User.exists({ email: { $in: emails } })) {
      throw new Error("Demo accounts already exist. Restore the original .env.seed.json first.");
    }
    const credentials = Object.fromEntries(emails.map(email =>
      [email, "Kh" + randomBytes(18).toString("base64url")]));
    writeFileSync(file, JSON.stringify(credentials, null, 2) + "\n", { flag: "wx", mode: 0o600 });
  }
  const passwords = JSON.parse(readFileSync(file, "utf8"));
  console.log("Inserted", await seed(auth.BETTER_AUTH_URL, passwords));
  console.log("Demo credentials are in the ignored .env.seed.json file.");
}

run().catch(error => {
  console.error("Seed failed:", error.name, error.code ?? "", error.name === "Error" ? error.message : "");
  process.exitCode = 1;
}).finally(disconnectDatabase);
