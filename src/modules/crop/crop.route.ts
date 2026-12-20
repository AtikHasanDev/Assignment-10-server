import { Router } from "express";
import { verifyAdmin, verifyToken } from "../../middlewares/auth.js";
import * as controller from "./crop.controller.js";

export function cropRouter(key: Uint8Array) {
  const router = Router();
  const admin = [verifyToken(key), verifyAdmin];

  router.get("/crops", controller.list);
  router.get("/crops/:id", controller.detail);
  router.get("/admin/crops", admin, controller.listAll);
  router.post("/crops", admin, controller.create);
  router.patch("/crops/:id", admin, controller.update);
  router.delete("/crops/:id", admin, controller.remove);
  return router;
}
