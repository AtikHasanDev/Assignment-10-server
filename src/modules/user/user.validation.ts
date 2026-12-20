import { z } from "zod";
import { registration } from "../auth/auth.validation.js";
import { roles } from "./user.model.js";

export const userId = z.string().regex(/^[a-f\d]{24}$/i);
export const listQuery = z.strictObject({ role: z.enum(roles).optional() });
export const verification = z.strictObject({ isVerified: z.boolean() });

const fields = registration.shape;
export const profile = z.strictObject({
  name: fields.name.optional(),
  district: fields.district.optional(),
  phone: fields.phone.optional(),
  address: fields.address,
  farmName: z.string().trim().min(1).max(120).optional(),
  image: z.url({ protocol: /^https$/ }).optional(),
});

export type ProfileInput = z.infer<typeof profile>;
