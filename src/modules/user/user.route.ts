import { Router } from "express";
import { verifyAdmin, verifyToken } from "../../middlewares/auth.js";
import { parsePhoto } from "./user.image.js";
import * as controller from "./user.controller.js";

export function userRouter(key: Uint8Array, imageKey?: string) {
  const router = Router();
  const token = verifyToken(key);
  router.use(["/profile", "/admin/users"], (_req, res, next) => {
    res.set("Cache-Control", "no-store");
    next();
  });
  router.get("/profile", token, controller.mine);
  router.patch("/profile", token, parsePhoto, controller.update(imageKey));
  router.get("/admin/users", token, verifyAdmin, controller.list);
  router.patch("/admin/users/:id/verify", token, verifyAdmin, controller.verify);
  return router;
}
