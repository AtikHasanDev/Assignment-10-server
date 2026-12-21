import { randomBytes } from "node:crypto";
import type { AuthConfig } from "../../config/auth.js";
import { AppError } from "../../middlewares/error-handler.js";
import { Batch } from "../batch/batch.model.js";
import { User } from "../user/user.model.js";
import { gateway } from "../payment/sandbox.js";
import { Order } from "./order.model.js";
import type { NewOrder, OrderQuery } from "./order.validation.js";

export async function checkout(buyerId: string, data: NewOrder, config: AuthConfig) {
  const [buyer, batch] = await Promise.all([
    User.findById(buyerId).lean(), Batch.findById(data.batchId).lean(),
  ]);
  if (!buyer || buyer.role !== "user") throw new AppError(403, "Buyer account required");
  if (!batch) throw new AppError(404, "Batch not found");
  if (batch.status !== "open" || batch.harvestDate.getTime() <= Date.now())
    throw new AppError(409, "Batch is no longer open for pre-orders");
  if (data.quantityKg < batch.minOrderKg || data.quantityKg > batch.availableKg)
    throw new AppError(409, "Quantity outside current batch limits");
  const { pricePerKg, deliveryCharge, cropName, image, harvestDate, operatorEmail, farmName } = batch;
  const cents = data.quantityKg * Math.round(pricePerKg * 100) + Math.round(deliveryCharge * 100);
  if (!Number.isSafeInteger(cents) || cents <= 0)
    throw new AppError(400, "Invalid order total");
  const sandbox = gateway(config);
  const order = await Order.create({
    ...data, batchTitle: batch.title, cropName, image, harvestDate, operatorEmail, farmName,
    buyerEmail: buyer.email, buyerName: buyer.name, pricePerKg, deliveryCharge, totalAmount: cents / 100,
    tranId: randomBytes(14).toString("hex"), callbackKey: randomBytes(24).toString("hex"),
  });
  try {
    const GatewayPageURL = await sandbox.start(order);
    return { orderId: order.id, tranId: order.tranId, totalAmount: order.totalAmount, GatewayPageURL };
  } catch (error) {
    await Order.updateOne({ _id: order._id, status: "pending" }, { status: "failed" });
    throw error;
  }
}

type Scope = { buyerEmail: string } | { operatorEmail: string } | { admin: true };

export function list(scope: Scope, filters: OrderQuery) {
  const owner = "admin" in scope ? {} : scope;
  return Order.find({ ...filters, ...owner }).sort({ createdAt: -1, _id: -1 }).lean();
}

export async function buyerOrder(buyerEmail: string, tranId: string) {
  const order = await Order.findOne({ tranId, buyerEmail }).lean();
  if (!order) throw new AppError(404, "Order not found");
  return order;
}

export async function batchOrders(operatorEmail: string, batchId: string) {
  if (!await Batch.exists({ _id: batchId, operatorEmail })) throw new AppError(404, "Batch not found");
  return list({ operatorEmail }, { batchId });
}
