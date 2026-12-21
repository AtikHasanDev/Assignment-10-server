import { Router, urlencoded } from "express";
import type { AuthConfig } from "../../config/auth.js";
import { verifyToken, verifyUser, verifyAdmin } from "../../middlewares/auth.js";
import * as controller from "./payment.controller.js";

export function paymentRouter(key: Uint8Array, config: AuthConfig, client: string) {
  const router = Router();
  const token = verifyToken(key);
  router.get(["/payments/my", "/payments"], token, verifyUser, controller.mine);
  router.get("/admin/payments", token, verifyAdmin, controller.all);
  router.post("/payment/:event", urlencoded({ extended: false, limit: "32kb" }), controller.receive(config, client));
  return router;
}
