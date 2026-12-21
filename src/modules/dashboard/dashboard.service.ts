import { Batch } from "../batch/batch.model.js";
import { Order } from "../order/order.model.js";
import { Payment } from "../payment/payment.model.js";
import { User } from "../user/user.model.js";

const purchased = { $and: [
  { $eq: ["$paymentStatus", "paid"] },
  { $in: ["$status", ["confirmed", "dispatched", "delivered"]] },
] };

// Sum currency in whole poisha to avoid accumulating floating point errors.
const poisha = (field: string) => ({ $round: [{ $multiply: [field, 100] }, 0] });

export async function buyerStats(buyerEmail: string) {
  const [orders] = await Order.aggregate([
    { $match: { buyerEmail } },
    { $group: {
      _id: null,
      totalOrders: { $sum: 1 },
      activeOrders: { $sum: { $cond: [{ $in: ["$status", ["confirmed", "dispatched"]] }, 1, 0] } },
      totalKgPurchased: { $sum: { $cond: [purchased, "$quantityKg", 0] } },
      spent: { $sum: { $cond: [purchased, poisha("$totalAmount"), 0] } },
    } },
  ]);
  return {
    totalOrders: orders?.totalOrders ?? 0,
    activeOrders: orders?.activeOrders ?? 0,
    totalKgPurchased: orders?.totalKgPurchased ?? 0,
    totalSpent: (orders?.spent ?? 0) / 100,
  };
}

async function batchStats(filter: { operatorEmail?: string }) {
  const [batches] = await Batch.aggregate([
    { $match: filter },
    { $group: {
      _id: null,
      totalBatches: { $sum: 1 },
      openBatches: { $sum: { $cond: [{ $eq: ["$status", "open"] }, 1, 0] } },
    } },
  ]);
  return { totalBatches: batches?.totalBatches ?? 0, openBatches: batches?.openBatches ?? 0 };
}

// Gross receipts include VALID payments even when an order awaits a refund.
export async function operatorStats(operatorEmail: string) {
  const [batches, [sales], [payments]] = await Promise.all([
    batchStats({ operatorEmail }),
    Order.aggregate([
      { $match: { operatorEmail, $expr: purchased } },
      { $group: { _id: null, kg: { $sum: "$quantityKg" } } },
    ]),
    Payment.aggregate([
      { $match: { operatorEmail, status: "VALID" } },
      { $group: { _id: null, revenue: { $sum: poisha("$amount") } } },
    ]),
  ]);
  return { ...batches, totalKgSold: sales?.kg ?? 0, totalRevenue: (payments?.revenue ?? 0) / 100 };
}

export async function adminStats() {
  const operator = { $eq: ["$role", "operator"] };
  const [[users], batches, months] = await Promise.all([
    User.aggregate([
      { $group: {
        _id: null,
        totalUsers: { $sum: 1 },
        totalOperators: { $sum: { $cond: [operator, 1, 0] } },
        pendingOperators: { $sum: { $cond: [
          { $and: [operator, { $ne: ["$isVerified", true] }] }, 1, 0,
        ] } },
      } },
    ]),
    batchStats({}),
    Payment.aggregate<{ _id: string; revenue: number }>([
      { $match: { status: "VALID" } },
      { $group: {
        _id: { $dateToString: { date: "$createdAt", format: "%Y-%m", timezone: "Asia/Dhaka" } },
        revenue: { $sum: poisha("$amount") },
      } },
      { $sort: { _id: 1 } },
    ]),
  ]);
  return {
    totalUsers: users?.totalUsers ?? 0,
    totalOperators: users?.totalOperators ?? 0,
    pendingOperators: users?.pendingOperators ?? 0,
    totalBatches: batches.totalBatches,
    totalRevenue: months.reduce((sum, row) => sum + row.revenue, 0) / 100,
    monthlyRevenue: months.map(row => ({ month: row._id, revenue: row.revenue / 100 })),
  };
}
