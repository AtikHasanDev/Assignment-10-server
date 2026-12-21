import { model, Schema } from "mongoose";

export const roles = ["user", "operator", "admin"] as const;
export type Role = typeof roles[number];

// Better Auth owns writes to this collection, including password-free Google accounts.
const userSchema = new Schema({
  name: { type: String, required: true },
  email: { type: String, required: true },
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

// Better Auth creates user_email_uidx. Older installations already have email_1.
// Do not drop or rename an equivalent unique index on the shared collection.
export async function ensureUserIndex() {
  await User.init();
  const indexes = await User.collection.indexes();
  if (indexes.some(index => index.unique && !index.sparse && !index.partialFilterExpression &&
    index.key.email === 1 && Object.keys(index.key).length === 1)) return;
  await User.collection.createIndex({ email: 1 }, { unique: true, name: "user_email_uidx" });
}
