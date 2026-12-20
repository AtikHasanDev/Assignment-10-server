import { model, Schema } from "mongoose";

export const roles = ["user", "operator", "admin"] as const;
export type Role = typeof roles[number];

// Better Auth owns writes to this collection, including password-free Google accounts.
const userSchema = new Schema({
  name: { type: String, required: true },
  email: { type: String, required: true, unique: true },
  emailVerified: Boolean,
  image: String,
  role: { type: String, enum: roles, default: "user", required: true },
  isVerified: { type: Boolean, default: false },
  phone: String,
  district: String,
  address: String,
  farmName: String,
  createdAt: Date,
  updatedAt: Date,
}, { collection: "user", versionKey: false });

export const User = model("User", userSchema);
