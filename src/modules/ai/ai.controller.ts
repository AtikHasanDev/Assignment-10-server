import type { RequestHandler } from "express";
import { z } from "zod";
import { AppError } from "../../middlewares/error-handler.js";
import { districts } from "../auth/auth.validation.js";
import { findActiveCrop } from "../crop/crop.service.js";
import { cropId } from "../crop/crop.validation.js";
import { publicDetail } from "../batch/batch.service.js";
import { batchId } from "../batch/batch.validation.js";
import { draftDescription, kitchenTips } from "./ai.service.js";

const input = z.strictObject({
  cropId, district: z.enum(districts), notes: z.string().trim().max(400).default(""),
});

export function describe(apiKey?: string, model?: string): RequestHandler {
  const checkLimit = requestLimit();
  return async (req, res) => {
    const { cropId, district, notes } = input.parse(req.body);
    const crop = await findActiveCrop(cropId);
    checkLimit(req.user!.id);
    const description = await draftDescription({ crop: crop.name, category: crop.category, district, notes }, apiKey, model);
    res.set("Cache-Control", "no-store").json({ description });
  };
}

function requestLimit() {
  const recent = new Map<string, number>();
  return (id: string) => {
    const now = Date.now();
    for (const [previous, until] of recent) if (until <= now) recent.delete(previous);

    if (recent.has(id)) throw new AppError(429, "Please wait a few seconds before requesting more AI assistance.");
    recent.set(id, now + 10000);
  };
}

const tipsInput = z.strictObject({ batchId });

export function tips(apiKey?: string, model?: string): RequestHandler {
  const checkLimit = requestLimit();
  return async (req, res) => {
    const { batchId } = tipsInput.parse(req.body);
    const batch = await publicDetail(batchId);
    checkLimit(req.user!.id);
    const advice = await kitchenTips({ crop: batch.cropName, category: batch.category }, apiKey, model);
    res.set("Cache-Control", "no-store").json(advice);
  };
}
