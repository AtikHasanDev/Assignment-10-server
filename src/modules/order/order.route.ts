import { randomBytes } from "node:crypto";
import { Router, urlencoded } from "express";
import { z } from "zod";
import type { AuthConfig } from "../../config/auth.js";
import { verifyToken, verifyUser, verifyOperator, verifyAdmin } from "../../middlewares/auth.js";
import { AppError } from "../../middlewares/error-handler.js";
import { districts } from "../auth/auth.validation.js";
import { Batch } from "../batch/batch.model.js";
import { batchId } from "../batch/batch.validation.js";
import { User } from "../user/user.model.js";
import { Order, Payment } from "./order.model.js";
import { gateway } from "./sandbox.js";

const input = z.strictObject({
  batchId, quantityKg: z.int().positive(), buyerPhone: z.string().trim().regex(/^(?:\+?88)?01[3-9]\d{8}$/),
  deliveryDistrict: z.enum(districts), deliveryAddress: z.string().trim().min(1).max(500),
});
const query = z.strictObject({
  status: z.enum(["pending", "confirmed", "dispatched", "delivered", "cancelled", "failed"]).optional(),
  batchId: batchId.optional(),
});
const transaction = z.string().regex(/^[a-f0-9]{28}$/);

export function orderRouter(key: Uint8Array, config: AuthConfig, client: string) {
  const router = Router();
  const token = verifyToken(key);
  router.post("/orders", token, verifyUser, async (req, res) => {
    const data = input.parse(req.body);
    const [buyer, batch] = await Promise.all([
      User.findById(req.user!.id).lean(), Batch.findById(data.batchId).lean(),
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
      res.status(201).json({ orderId: order.id, tranId: order.tranId, totalAmount: order.totalAmount, GatewayPageURL });
    } catch (error) {
      await Order.updateOne({ _id: order._id, status: "pending" }, { status: "failed" });
      throw error;
    }
  });

  router.get("/orders", token, verifyUser, async (req, res) => {
    res.json(await Order.find({ ...query.parse(req.query), buyerEmail: req.user!.email }).sort("-createdAt").lean());
  });
  router.get("/orders/:tranId", token, verifyUser, async (req, res) => {
    const order = await Order.findOne({ tranId: transaction.parse(req.params.tranId), buyerEmail: req.user!.email }).lean();
    if (!order) throw new AppError(404, "Order not found");
    res.json(order);
  });
  router.get("/operator/orders", token, verifyOperator, async (req, res) => {
    res.json(await Order.find({ ...query.parse(req.query), operatorEmail: req.user!.email }).sort("-createdAt").lean());
  });
  router.get("/admin/orders", token, verifyAdmin, async (req, res) => {
    res.json(await Order.find(query.parse(req.query)).sort("-createdAt").lean());
  });
  router.get("/payments", token, verifyUser, async (req, res) => {
    res.json(await Payment.find({ buyerEmail: req.user!.email }).sort("-createdAt").lean());
  });
  router.get("/admin/payments", token, verifyAdmin, async (_req, res) => {
    res.json(await Payment.find().sort("-createdAt").lean());
  });

  router.post("/payment/:event", urlencoded({ extended: false, limit: "32kb" }), async (req, res) => {
    const event = z.enum(["success", "ipn", "fail", "cancel"]).parse(req.params.event);
    const tranId = transaction.parse(req.body?.tran_id);
    const order = await Order.findOne({ tranId }).select("+callbackKey").lean();
    if (!order) throw new AppError(404, "Order not found");
    const success = event === "success" || event === "ipn";
    if (!success && req.query.key !== order.callbackKey) throw new AppError(403, "Invalid callback");
    const verified = success
      ? await gateway(config).validate(order, z.string().min(1).max(50).parse(req.body?.val_id))
      : null;
    const outcome = await Order.db.transaction(async session => {
      const current = await Order.findById(order._id).session(session).orFail();
      if (current.paymentStatus !== "unpaid") return current.paymentStatus;
      if (!verified && current.status !== "pending") return "unpaid";
      if (verified) {
        // The conditional write and order transition commit together, even for concurrent IPNs.
        const stock = await Batch.updateOne({
          _id: current.batchId, status: "open", harvestDate: { $gt: new Date() },
          availableKg: { $gte: current.quantityKg },
        }, { $inc: { availableKg: -current.quantityKg } }, { session });
        current.status = stock.modifiedCount ? "confirmed" : "cancelled";
        current.paymentStatus = stock.modifiedCount ? "paid" : "refund_pending";
      } else {
        current.status = "failed";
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
    if (event === "ipn") return res.sendStatus(200);
    const page = outcome === "paid" ? "success" : outcome === "refund_pending" ? "refund-pending" : event;
    res.redirect(303, client + "/payment/" + page + "?tranId=" + tranId);
  });
  return router;
}
