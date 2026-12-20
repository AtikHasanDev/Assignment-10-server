import { Types } from "mongoose";
import { AppError } from "../../middlewares/error-handler.js";
import { Crop, nameCollation } from "./crop.model.js";
import type { CropInput } from "./crop.validation.js";

export function listCrops(includeInactive = false) {
  return Crop.find(includeInactive ? {} : { isActive: true })
    .collation(nameCollation).sort({ name: 1 }).lean();
}

export async function findActiveCrop(id: string) {
  const crop = await Crop.findOne({ _id: id, isActive: true }).lean();
  if (!crop) throw new AppError(404, "Crop not found");
  return crop;
}

export function addCrop(input: CropInput) {
  return Crop.create(input);
}

export async function editCrop(id: string, changes: Partial<CropInput>) {
  const crop = await Crop.findByIdAndUpdate(id, { $set: changes }, {
    returnDocument: "after", runValidators: true,
  }).lean();
  if (!crop) throw new AppError(404, "Crop not found");
  return crop;
}

export async function deleteCrop(id: string) {
  const crop = await Crop.findById(id).select("+batchRevision").lean();
  if (!crop) throw new AppError(404, "Crop not found");
  // Even completed and cancelled batches retain the crop reference.
  const batch = await Crop.db.collection("batches").findOne(
    { cropId: new Types.ObjectId(id) }, { projection: { _id: 1 } },
  );
  if (batch) throw new AppError(409, "A batch uses this crop. Deactivate it instead.");
  const result = await Crop.deleteOne({ _id: id, batchRevision: crop.batchRevision ?? null });
  if (!result.deletedCount) throw new AppError(409, "Crop changed. Refresh and try again.");
}
