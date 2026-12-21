import { model, Schema, type InferSchemaType } from "mongoose";

const text = { type: String, required: true } as const;
const amount = { type: Number, required: true, min: 0 } as const;
const batchId = { type: Schema.Types.ObjectId, required: true, ref: "Batch" } as const;
const order = new Schema({
  batchId, batchTitle: text, cropName: text, image: text, harvestDate: { type: Date, required: true },
  operatorEmail: text, farmName: text, buyerName: text, buyerEmail: text,
  buyerPhone: text, deliveryAddress: text, deliveryDistrict: text,
  quantityKg: { ...amount, min: 1, validate: Number.isSafeInteger },
  pricePerKg: amount, deliveryCharge: amount, totalAmount: amount,
  status: { ...text, enum: ["pending", "confirmed", "dispatched", "delivered", "failed", "cancelled"], default: "pending" },
  paymentStatus: { ...text, enum: ["unpaid", "paid", "refund_pending"], default: "unpaid" },
  tranId: { ...text, unique: true },
  callbackKey: { ...text, select: false },
}, { timestamps: true, versionKey: false });
order.index({ buyerEmail: 1, createdAt: -1 });
order.index({ operatorEmail: 1, createdAt: -1 });
order.index({ batchId: 1, status: 1 });
export type Checkout = InferSchemaType<typeof order>;
export const Order = model("Order", order);

const payment = new Schema({
  orderId: { type: Schema.Types.ObjectId, ref: "Order", required: true },
  batchId, tranId: text, valId: { type: String, unique: true, sparse: true },
  amount, currency: { ...text, enum: ["BDT"] }, cardType: String,
  status: { ...text, enum: ["VALID", "FAILED", "CANCELLED"] },
  buyerEmail: text, operatorEmail: text, cropName: text,
}, { timestamps: { updatedAt: false }, versionKey: false });
payment.index({ tranId: 1, status: 1 }, { unique: true });
export const Payment = model("Payment", payment);
