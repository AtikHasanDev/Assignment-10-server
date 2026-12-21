import { Router } from "express";
import { verifyAdmin, verifyOperator, verifyToken, verifyUser } from "../../middlewares/auth.js";
import * as controller from "./dashboard.controller.js";

export function dashboardRouter(key: Uint8Array) {
  const router = Router();
  const auth = verifyToken(key);
  router.get("/user/stats", auth, verifyUser, controller.buyer);
  router.get("/operator/stats", auth, verifyOperator, controller.operator);
  router.get("/admin/stats", auth, verifyAdmin, controller.admin);
  return router;
}
