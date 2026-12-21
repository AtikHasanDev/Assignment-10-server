import { model, Schema } from "mongoose";

const text = { type: String, required: true } as const;
const amount = { type: Number, required: true, min: 0 } as const;
const batchId = { type: Schema.Types.ObjectId, required: true, ref: "Batch" } as const;
const payment = new Schema({
  orderId: { type: Schema.Types.ObjectId, ref: "Order", required: true },
  batchId, tranId: text, valId: { type: String, unique: true, sparse: true },
  amount, currency: { ...text, enum: ["BDT"] }, cardType: String,
  status: { ...text, enum: ["VALID", "FAILED", "CANCELLED"] },
  buyerEmail: text, operatorEmail: text, cropName: text,
}, { timestamps: { updatedAt: false }, versionKey: false });
payment.index({ tranId: 1, status: 1 }, { unique: true });
export const Payment = model("Payment", payment);
