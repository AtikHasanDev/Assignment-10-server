import { Router } from "express";
import { verifyToken, verifyUser, verifyVerifiedOperator } from "../../middlewares/auth.js";
import { describe, tips } from "./ai.controller.js";

export function aiRouter(key: Uint8Array, apiKey?: string, model?: string) {
  const router = Router();
  router.post("/ai/batch-description", verifyToken(key), verifyVerifiedOperator, describe(apiKey, model));
  router.post("/ai/kitchen-tips", verifyToken(key), verifyUser, tips(apiKey, model));
  return router;
}
