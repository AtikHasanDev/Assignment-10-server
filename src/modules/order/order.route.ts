import { Router } from "express";
import type { AuthConfig } from "../../config/auth.js";
import { verifyToken, verifyUser, verifyOperator, verifyAdmin } from "../../middlewares/auth.js";
import * as controller from "./order.controller.js";

export function orderRouter(key: Uint8Array, config: AuthConfig) {
  const router = Router();
  const token = verifyToken(key);
  router.post("/orders", token, verifyUser, controller.create(config));
  router.get(["/orders/my", "/orders"], token, verifyUser, controller.mine);
  router.get("/orders/:tranId", token, verifyUser, controller.detail);
  router.get("/operator/orders", token, verifyOperator, controller.operator);
  router.get("/batches/:id/orders", token, verifyOperator, controller.forBatch);
  router.get("/admin/orders", token, verifyAdmin, controller.all);
  return router;
}
