import { Router } from "express";
import { verifyToken, verifyVerifiedOperator } from "../../middlewares/auth.js";
import { describe } from "./ai.controller.js";

export function aiRouter(key: Uint8Array, apiKey?: string, model?: string) {
  const router = Router();
  router.post("/ai/batch-description", verifyToken(key), verifyVerifiedOperator, describe(apiKey, model));
  return router;
}
