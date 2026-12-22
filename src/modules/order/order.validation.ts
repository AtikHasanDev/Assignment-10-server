import { z } from "zod";
import { districts } from "../auth/auth.validation.js";
import { batchId } from "../batch/batch.validation.js";

export const createOrder = z.strictObject({
  batchId, quantityKg: z.int().positive(), buyerPhone: z.string().trim().regex(/^(?:\+?88)?01[3-9]\d{8}$/),
  deliveryPostcode: z.string().trim().regex(/^[0-9]{4}$/), deliveryDistrict: z.enum(districts), deliveryAddress: z.string().trim().min(1).max(500),
});
export const orderQuery = z.strictObject({
  status: z.enum(["pending", "confirmed", "dispatched", "delivered", "cancelled", "failed"]).optional(),
  batchId: batchId.optional(),
});
export const transactionId = z.string().regex(/^[a-f0-9]{28}$/);

export type NewOrder = z.infer<typeof createOrder>;
export type OrderQuery = z.infer<typeof orderQuery>;
