import { model, Schema } from "mongoose";
import { categories } from "../crop/crop.validation.js";
import { districts } from "../auth/auth.validation.js";
import { statuses } from "./batch.validation.js";

const text = { type: String, required: true, trim: true } as const;
const kg = { type: Number, required: true, min: 1, validate: Number.isSafeInteger } as const;
const money = { type: Number, required: true, min: 0.01 } as const;
const schema = new Schema({
  cropId: { type: Schema.Types.ObjectId, ref: "Crop", required: true, immutable: true },
  cropName: text,
  category: { ...text, enum: categories },
  title: text,
  description: text,
  image: text,
  district: { ...text, enum: districts },
  harvestDate: { type: Date, required: true },
  totalKg: kg,
  availableKg: { ...kg, min: 0 },
  minOrderKg: kg,
  pricePerKg: money,
  deliveryCharge: money,
  status: { type: String, required: true, enum: statuses, default: "open" },
  operatorName: text,
  operatorEmail: { ...text, immutable: true },
  farmName: text,
}, { collection: "batches", timestamps: { updatedAt: false }, versionKey: false });

schema.index({ status: 1, createdAt: -1, _id: -1 });
schema.index({ status: 1, pricePerKg: 1, _id: 1 });
schema.index({ status: 1, harvestDate: 1, _id: 1 });
schema.index({ operatorEmail: 1, createdAt: -1, _id: -1 });
schema.index({ cropId: 1 });

export const Batch = model("Batch", schema);
