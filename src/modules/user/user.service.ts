import { AppError } from "../../middlewares/error-handler.js";
import { User, type Role } from "./user.model.js";
import type { ProfileInput } from "./user.validation.js";

const summary = "name email image role district farmName isVerified createdAt";
const details = summary + " address phone updatedAt";

export function listUsers(role?: Role) {
  return User.find(role ? { role } : {}).select(summary).sort({ createdAt: -1, _id: -1 }).lean();
}

export async function setVerification(id: string, isVerified: boolean) {
  const operator = await User.findOneAndUpdate(
    { _id: id, role: "operator" },
    { $set: { isVerified, updatedAt: new Date() } },
    { returnDocument: "after", runValidators: true },
  ).select(summary).lean();
  if (!operator) throw new AppError(404, "Operator not found");
  return operator;
}

export async function getProfile(id: string) {
  const user = await User.findById(id).select(details).lean();
  if (!user) throw new AppError(404, "Profile not found");
  return user;
}

export async function updateProfile(id: string, changes: ProfileInput) {
  const user = await User.findOneAndUpdate(
    { _id: id, ...(changes.farmName !== undefined && { role: "operator" }) },
    { $set: { ...changes, updatedAt: new Date() } },
    { returnDocument: "after", runValidators: true },
  ).select(details).lean();
  if (!user) throw new AppError(404, "Profile not found");
  return user;
}
