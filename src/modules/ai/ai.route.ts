import { Router } from "express";
import { z } from "zod";
import { verifyToken, verifyVerifiedOperator } from "../../middlewares/auth.js";
import { AppError } from "../../middlewares/error-handler.js";
import { districts } from "../auth/auth.validation.js";
import { findActiveCrop } from "../crop/crop.service.js";
import { cropId } from "../crop/crop.validation.js";
import { draftDescription } from "./ai.service.js";

const input = z.strictObject({
  cropId, district: z.enum(districts), notes: z.string().trim().max(400).default(""),
});

export function aiRouter(key: Uint8Array, apiKey?: string, model?: string) {
  const router = Router();
  const recent = new Map<string, number>();
  router.post("/ai/batch-description", verifyToken(key), verifyVerifiedOperator, async (req, res) => {
    const { cropId, district, notes } = input.parse(req.body);
    const crop = await findActiveCrop(cropId);
    const now = Date.now();
    for (const [id, until] of recent) if (until <= now) recent.delete(id);
    const id = req.user!.id;
    if (recent.has(id)) throw new AppError(429, "Please wait a few seconds before requesting another draft.");
    recent.set(id, now + 10000);
    const description = await draftDescription({ crop: crop.name, category: crop.category, district, notes }, apiKey, model);
    res.set("Cache-Control", "no-store").json({ description });
  });
  return router;
}
