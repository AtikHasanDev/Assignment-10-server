import { parsePhoto, uploadPhoto } from "../user/user.image.js";
import { AppError } from "../../middlewares/error-handler.js";
import { Router } from "express";
import { verifyAdmin, verifyOperator, verifyToken, verifyVerifiedOperator } from "../../middlewares/auth.js";
import * as controller from "./batch.controller.js";

export function batchRouter(key: Uint8Array, imageKey?: string) {
  const router = Router();
  const token = verifyToken(key);
  const writer = [token, verifyVerifiedOperator];

  router.get("/batches", controller.list);
  router.get("/batches/:id", controller.detail);
  router.get("/operator/batches", token, verifyOperator, controller.mine);
  router.get("/admin/batches", token, verifyAdmin, controller.all);
  router.post("/operator/batch-image", ...writer, parsePhoto, async (req, res) => {
    if (!req.file) throw new AppError(400, "Choose a batch photo");
    const image = await uploadPhoto(req.file.buffer, imageKey, 1600);
    res.status(201).json({ image });
  });
  router.post("/batches", writer, controller.create);
  router.patch("/batches/:id", writer, controller.edit);
  router.patch("/batches/:id/status", writer, controller.transition);
  router.delete("/batches/:id", writer, controller.remove);
  return router;
}
