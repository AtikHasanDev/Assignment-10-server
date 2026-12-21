import type { AuthConfig } from "../../config/auth.js";
import { AppError } from "../../middlewares/error-handler.js";
import { Batch } from "../batch/batch.model.js";
import { Order } from "../order/order.model.js";
import { Payment } from "./payment.model.js";
import { gateway } from "./sandbox.js";
import type { Callback } from "./payment.validation.js";

export function list(scope: { buyerEmail: string } | { admin: true }) {
  return Payment.find("admin" in scope ? {} : scope).sort({ createdAt: -1, _id: -1 }).lean();
}

export async function settle(config: AuthConfig, data: Callback) {
  const { event, tranId } = data;
  const order = await Order.findOne({ tranId }).select("+callbackKey").lean();
  if (!order) throw new AppError(404, "Order not found");
  const success = "valId" in data;
  if (!success && (!data.key || data.key !== order.callbackKey)) throw new AppError(403, "Invalid callback");
  const verified = success
    ? await gateway(config).validate(order, data.valId)
    : null;
  return Order.db.transaction(async session => {
    const current = await Order.findById(order._id).session(session).orFail();
    if (current.paymentStatus !== "unpaid") return current.paymentStatus;
    if (!verified && current.status !== "pending") return "unpaid";
    if (verified) {
      // The conditional write and order transition commit together, even for concurrent IPNs.
      const now = new Date();
      const stock = await Batch.updateOne({
        _id: current.batchId, status: "open", harvestDate: { $gt: now },
        availableKg: { $gte: current.quantityKg },
      }, { $inc: { availableKg: -current.quantityKg } }, { session });
      current.status = stock.modifiedCount ? "confirmed" : "cancelled";
      current.paymentStatus = stock.modifiedCount ? "paid" : "refund_pending";
      // Only diagnose a rejected reservation. The conditional update above owns stock.
      if (!stock.modifiedCount) {
        const batch = await Batch.findById(current.batchId).select("status harvestDate availableKg").session(session).lean();
        current.paymentIssue = !batch || batch.status !== "open" || batch.harvestDate <= now
          ? "unavailable" : batch.availableKg === 0 ? "sold_out" : "insufficient_stock";
      } else {
        current.paymentIssue = undefined;
      }
    } else {
      current.status = "failed";
      current.paymentIssue = event === "cancel" ? "cancelled" : "failed";
    }
    await current.save({ session, validateModifiedOnly: true });
    await Payment.create([{
      orderId: current._id, batchId: current.batchId, tranId, ...verified,
      amount: current.totalAmount, currency: "BDT", buyerEmail: current.buyerEmail,
      operatorEmail: current.operatorEmail, cropName: current.cropName,
      status: verified ? "VALID" : event === "fail" ? "FAILED" : "CANCELLED",
    }], { session });
    return current.paymentStatus;
  });
}
