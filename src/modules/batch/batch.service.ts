import type { ClientSession } from "mongoose";
import { AppError } from "../../middlewares/error-handler.js";
import { Crop } from "../crop/crop.model.js";
import { User } from "../user/user.model.js";
import { Batch } from "./batch.model.js";
import type { statuses, BatchQuery, NewBatch, BatchEdit, NextStatus } from "./batch.validation.js";

const newest = { createdAt: -1, _id: -1 } as const;
const notFound = () => new AppError(404, "Batch not found");

const publicSort = {
  newest,
  "price-asc": { pricePerKg: 1, _id: 1 },
  "price-desc": { pricePerKg: -1, _id: -1 },
  "harvest-asc": { harvestDate: 1, _id: 1 },
} as const;

export async function publicBatches({ search, category, district, sort, page, limit }: BatchQuery) {
  // Treat regex characters in buyer searches as ordinary text.
  const term = search ? new RegExp(search.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "i") : null;
  const filter = {
    status: "open" as const,
    ...(category && { category }),
    ...(district && { district }),
    ...(term && { $or: [{ title: term }, { cropName: term }] }),
  };

  const [batches, total] = await Promise.all([
    Batch.find(filter).select("-operatorEmail").sort(publicSort[sort])
      .skip((page - 1) * limit).limit(limit).lean(),
    Batch.countDocuments(filter),
  ]);
  return { batches, total, page, totalPages: Math.ceil(total / limit) };
}

export async function publicDetail(id: string) {
  const batch = await Batch.findById(id).select("-operatorEmail").lean();
  if (!batch) throw notFound();
  return batch;
}

export function managedBatches(filter: { operatorEmail?: string; status?: typeof statuses[number] }) {
  return Batch.find(filter).sort(newest).lean();
}

export async function create(email: string, input: NewBatch) {
  return Batch.db.transaction(async session => {
    const operator = await User.findOne({ email, role: "operator", isVerified: true })
      .session(session).lean();
    if (!operator?.farmName) throw new AppError(403, "Verified farm required");

    // A concurrent crop delete must see either this revision or the new batch.
    const crop = await Crop.findOneAndUpdate(
      { _id: input.cropId, isActive: true }, { $inc: { batchRevision: 1 } }, { session },
    );
    if (!crop) throw new AppError(404, "Active crop not found");
    return new Batch({
      ...input, cropName: crop.name, category: crop.category,
      operatorName: operator.name, operatorEmail: email, farmName: operator.farmName,
      availableKg: input.totalKg, status: "open",
    }).save({ session });
  });
}

async function owned(id: string, operatorEmail: string, session: ClientSession) {
  const batch = await Batch.findOne({ _id: id, operatorEmail }).session(session);
  if (!batch) throw notFound();
  return batch;
}

export function edit(id: string, email: string, changes: BatchEdit) {
  return Batch.db.transaction(async session => {
    const batch = await owned(id, email, session);
    if (batch.status !== "open") throw new AppError(409, "Only open batches can be edited");
    const sold = batch.totalKg - batch.availableKg;
    batch.set(changes);
    if (batch.totalKg < sold) throw new AppError(409, "Total kg cannot be below kg sold");
    if (batch.minOrderKg > batch.totalKg) throw new AppError(400, "Minimum exceeds total kg");
    batch.availableKg = batch.totalKg - sold;
    return batch.save({ session });
  });
}

export function remove(id: string, email: string) {
  return Batch.db.transaction(async session => {
    const batch = await owned(id, email, session);
    const order = await Batch.db.collection("orders").findOne({
      batchId: batch._id, status: { $in: ["confirmed", "dispatched", "delivered"] },
    }, { session, projection: { _id: 1 } });
    if (order) throw new AppError(409, "This batch has confirmed orders");
    await batch.deleteOne({ session });
  });
}

export function changeStatus(id: string, email: string, next: NextStatus) {
  return Batch.db.transaction(async session => {
    const batch = await owned(id, email, session);
    const previous = next === "delivered" ? "dispatched" : "open";
    if (batch.status !== previous) throw new AppError(409, "Invalid batch status change");
    batch.status = next;
    await batch.save({ session });
    await Batch.db.collection("orders").updateMany({
      batchId: batch._id, status: previous === "open" ? "confirmed" : "dispatched",
    }, { $set: {
      status: next, ...(next === "cancelled" && { paymentStatus: "refund_pending" }),
    } }, { session });
    return batch;
  });
}
