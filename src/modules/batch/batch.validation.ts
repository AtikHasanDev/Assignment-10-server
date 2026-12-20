import { z } from "zod";
import { districts } from "../auth/auth.validation.js";
import { categories, cropId } from "../crop/crop.validation.js";

export const batchId = z.string().regex(/^[a-f\d]{24}$/i);
export const statuses = ["open", "dispatched", "delivered", "cancelled"] as const;
export const statusChange = z.strictObject({ status: z.enum(statuses).exclude(["open"]) });
export const statusFilter = z.strictObject({ status: z.enum(statuses).optional() });

const positiveInteger = z.string().regex(/^[1-9]\d*$/).transform(Number).pipe(z.int().positive());

export const batchQuery = z.strictObject({
  search: z.string().trim().max(160).regex(/^[^\u0000]*$/).optional(),
  category: z.enum(categories).optional(),
  district: z.enum(districts).optional(),
  sort: z.enum(["newest", "price-asc", "price-desc", "harvest-asc"]).default("newest"),
  page: positiveInteger.default(1),
  limit: positiveInteger.pipe(z.number().max(9)).default(9),
}).refine(({ page, limit }) => Number.isSafeInteger((page - 1) * limit), { path: ["page"] });

export type BatchQuery = z.infer<typeof batchQuery>;

const kg = z.int().positive();
const amount = z.number().positive().multipleOf(0.01);
const harvest = z.iso.date()
  .transform(day => new Date(day + "T00:00:00+06:00"))
  .refine(date => date.getTime() > Date.now(), "Choose a future harvest date");

const editable = z.strictObject({
  title: z.string().trim().min(1).max(160),
  description: z.string().trim().min(1).max(3000),
  image: z.url({ protocol: /^https?$/ }),
  district: z.enum(districts),
  harvestDate: harvest,
  totalKg: kg,
  minOrderKg: kg,
  pricePerKg: amount,
  deliveryCharge: amount,
});

export const createBatch = editable.extend({ cropId })
  .refine(data => data.minOrderKg <= data.totalKg, { path: ["minOrderKg"] });
export const updateBatch = editable.partial().refine(data => Object.keys(data).length > 0);
export type NewBatch = z.infer<typeof createBatch>;
export type BatchEdit = z.infer<typeof updateBatch>;
export type NextStatus = z.infer<typeof statusChange>["status"];
