import { model, Schema } from "mongoose";
import { categories } from "./crop.validation.js";

const schema = new Schema({
  name: { type: String, required: true, trim: true, maxlength: 120 },
  category: { type: String, required: true, enum: categories },
  image: { type: String, required: true },
  season: { type: String, required: true, trim: true, maxlength: 100 },
  description: { type: String, required: true, trim: true, maxlength: 1000 },
  batchRevision: { type: Number, select: false },
  isActive: { type: Boolean, default: true, required: true },
}, { collection: "crops", timestamps: { updatedAt: false }, versionKey: false });

export const nameCollation = { locale: "en", strength: 2 };
schema.index({ name: 1 }, { unique: true, collation: nameCollation });

export const Crop = model("Crop", schema);
