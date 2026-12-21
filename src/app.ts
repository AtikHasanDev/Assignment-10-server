import { paymentRouter } from "./modules/payment/payment.route.js";
import { aiRouter } from "./modules/ai/ai.route.js";
import { dashboardRouter } from "./modules/dashboard/dashboard.route.js";
import { orderRouter } from "./modules/order/order.route.js";
import type { AuthConfig } from "./config/auth.js";
import { registerAuth } from "./modules/auth/auth.route.js";
import { cropRouter } from "./modules/crop/crop.route.js";
import { userRouter } from "./modules/user/user.route.js";
import { batchRouter } from "./modules/batch/batch.route.js";
import { fileURLToPath } from "node:url";
import express from "express";
import cors from "cors";
import helmet from "helmet";
import { healthRouter } from "./modules/health/health.route.js";
import { AppError, errorHandler } from "./middlewares/error-handler.js";

export function createApp(clientUrl: string, config?: AuthConfig) {
  const app = express();
  app.use(helmet());
  app.use(cors({ origin: clientUrl, credentials: true }));
  app.use("/harvest", helmet.crossOriginResourcePolicy({ policy: "cross-origin" }),
    express.static(fileURLToPath(new URL("../public/harvest/", import.meta.url)), { maxAge: "1d" }));
  if (config) registerAuth(app, config, clientUrl);
  app.use(express.json());
  if (config) {
    const key = new TextEncoder().encode(config.JWT_SECRET);
    app.use("/api",
      userRouter(key, config.IMGBB_API_KEY),
      cropRouter(key),
      batchRouter(key, config.IMGBB_API_KEY),
      orderRouter(key, config),
      paymentRouter(key, config, clientUrl),
      dashboardRouter(key),
      aiRouter(key, config.GEMINI_API_KEY, config.GEMINI_MODEL),
    );
  }
  app.use("/api/health", healthRouter);
  app.use((_req, _res, next) => next(new AppError(404, "Route not found")));
  app.use(errorHandler);
  return app;
}
