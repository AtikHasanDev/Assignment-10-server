import { z } from "zod";

export const categories = [
  "Fruit", "Vegetable", "Rice & Grain", "Fish", "Honey & Dairy", "Spice",
] as const;

export const cropId = z.string().regex(/^[a-f\d]{24}$/i);
export const createCrop = z.strictObject({
  name: z.string().trim().min(1).max(120).transform(name => name.replace(/\s+/g, " ")),
  category: z.enum(categories),
  image: z.url({ protocol: /^https?$/ }),
  season: z.string().trim().min(1).max(100),
  description: z.string().trim().min(1).max(1000),
  isActive: z.boolean().optional(),
});

export const updateCrop = createCrop.partial().refine(data => Object.keys(data).length > 0);
export type CropInput = z.infer<typeof createCrop>;
