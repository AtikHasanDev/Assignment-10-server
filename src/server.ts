import { Order } from "./modules/order/order.model.js";
import { Payment } from "./modules/payment/payment.model.js";
import "dotenv/config";
import { readAuthEnv } from "./config/auth.js";
import { Batch } from "./modules/batch/batch.model.js";
import { Crop } from "./modules/crop/crop.model.js";
import { ensureUserIndex } from "./modules/user/user.model.js";
import { once } from "node:events";
import { createApp } from "./app.js";
import { readEnv } from "./config/env.js";
import { connectDatabase, disconnectDatabase } from "./config/database.js";

async function start() {
  const env = readEnv(process.env);
  const auth = readAuthEnv(process.env);
  await connectDatabase(env.MONGODB_URI);
  await Promise.all([ensureUserIndex(), Crop.init(), Batch.init(), Order.init(), Payment.init()]);
  const server = createApp(env.CLIENT_URL, auth).listen(env.PORT);
  await once(server, "listening");
  console.log(`KrishiHaat API listening on port ${env.PORT}`);

  const shutdown = () => {
    server.close(() => {
      disconnectDatabase().catch(() => {
        console.error("Database shutdown failed");
        process.exitCode = 1;
      });
    });
  };
  process.once("SIGINT", shutdown);
  process.once("SIGTERM", shutdown);
}

start().catch(async (error) => {
  const message = error instanceof Error && error.message.startsWith("Check environment settings:")
    ? error.message : "API startup failed. Check MongoDB connectivity and port availability.";
  console.error(message);
  process.exitCode = 1;
  await disconnectDatabase();
});
