import type { AuthConfig } from "./config/auth.js";
import { registerAuth } from "./modules/auth/auth.route.js";
import express from "express";
import cors from "cors";
import helmet from "helmet";
import { healthRouter } from "./modules/health/health.route.js";
import { AppError, errorHandler } from "./middlewares/error-handler.js";

export function createApp(clientUrl: string, config?: AuthConfig) {
  const app = express();
  app.use(helmet());
  app.use(cors({ origin: clientUrl, credentials: true }));
  if (config) registerAuth(app, config, clientUrl);
  app.use(express.json());
  app.use("/api/health", healthRouter);
  app.use((_req, _res, next) => next(new AppError(404, "Route not found")));
  app.use(errorHandler);
  return app;
}
