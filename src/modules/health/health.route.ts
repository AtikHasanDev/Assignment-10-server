import { Router } from "express";
import { databaseReady } from "../../config/database.js";

export const healthRouter = Router();

healthRouter.get("/", (_req, res) => {
  res.json({ service: "krishihaat-server", status: "ok" });
});

healthRouter.get("/ready", (_req, res) => {
  const ready = databaseReady();
  res.status(ready ? 200 : 503).json({ ready });
});
