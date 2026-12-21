import { randomBytes } from "node:crypto";
import { Order } from "../modules/order/order.model.js";
import { Payment } from "../modules/payment/payment.model.js";
import { hashPassword } from "better-auth/crypto";
import { Types } from "mongoose";
import { Batch } from "../modules/batch/batch.model.js";
import { Crop } from "../modules/crop/crop.model.js";
import { ensureUserIndex, User } from "../modules/user/user.model.js";
import { people, produce } from "./seed-data.js";

const id = (group: number, index: number) =>
  new Types.ObjectId("6b100000cafe" + group.toString().padStart(4, "0") + index.toString().padStart(8, "0"));

export const emails = people.map(([alias]) => alias + "@krishihaat.example.com");
const day = 86_400_000;

function harvestDate(now: number, month: number, index: number, past: boolean) {
  const today = new Date(now + 6 * 3600000);
  today.setUTCHours(0, 0, 0, 0);
  const midnight = today.getTime() - 6 * 3600000;
  if (past) return new Date(midnight - (index === 22 ? 1 : 7) * day);
  const soon = midnight + (7 + index) * day;
  if (!month || month === today.getUTCMonth() + 1) return new Date(soon);
  const target = new Date(Date.UTC(today.getUTCFullYear(), month - 1, 5 + index % 20, -6));
  if (target.getTime() <= midnight) target.setUTCFullYear(target.getUTCFullYear() + 1);
  return target;
}

// Each original zero-stock batch represents eight historical purchases.
// The remaining four batches get one partial purchase each.
const full = [2, 9, 18, 22];
const partial = [0, 1, 7, 11];
const saleBatches = [...full, ...partial];

async function seedSales(session: import("mongoose").ClientSession, now: number) {
  const buyers = await User.find({ role: "user", email: { $in: emails.slice(7) } }).session(session);
  let count = 0;
  for (const i of saleBatches) {
    const batch = await Batch.findById(id(3, i)).session(session).orFail();
    // Never rebuild sales or override stock for a batch already in use.
    if (await Order.exists({ batchId: batch._id }).session(session)) continue;
    if (await Payment.exists({ batchId: batch._id }).session(session)) continue;
    const historical = full.includes(i);
    const expectedStatus = i === 18 ? "delivered" : i === 22 ? "dispatched" : "open";
    const farm = produce[i % produce.length][7];
    if (batch.status !== expectedStatus || batch.operatorEmail !== emails[farm] ||
        batch.availableKg !== (historical ? 0 : batch.totalKg)) continue;
    const split = historical ? 8 : 1;
    const sold = historical ? batch.totalKg : batch.minOrderKg * 3;
    if (Math.floor(sold / split) < batch.minOrderKg || (!historical && sold >= batch.totalKg)) continue;
    const start = (batch.get("createdAt") as Date).getTime();
    const end = Math.min(now, batch.harvestDate.getTime());
    if (end - start < 60000) continue;

    const orders = [];
    const payments = [];
    for (let j = 0; j < split; j++) {
      const buyerIndex = 7 + (historical ? j : partial.indexOf(i));
      const buyer = buyers.find(b => b.email === emails[buyerIndex] && b._id.equals(id(1, buyerIndex)));
      if (!buyer) throw new Error("Expected original demo buyer");
      const index = i * 10 + j;
      const tranId = "de00" + id(5, index).toHexString();
      const quantityKg = Math.floor(sold / split) + (j < sold % split ? 1 : 0);
      const totalAmount = (quantityKg * Math.round(batch.pricePerKg * 100) + Math.round(batch.deliveryCharge * 100)) / 100;
      const createdAt = new Date(start + (end - start - 30000) * (j + 1) / (split + 1));
      const paidAt = new Date(createdAt.getTime() + 30000);
      const common = { batchId: batch._id, cropName: batch.cropName, operatorEmail: batch.operatorEmail,
        buyerEmail: buyer.email, tranId };
      orders.push({ ...common, _id: id(5, index), batchTitle: batch.title, image: batch.image,
        harvestDate: batch.harvestDate, farmName: batch.farmName, buyerName: buyer.name,
        buyerPhone: buyer.phone, deliveryAddress: buyer.address, deliveryDistrict: buyer.district,
        quantityKg, pricePerKg: batch.pricePerKg, deliveryCharge: batch.deliveryCharge, totalAmount,
        status: batch.status === "open" ? "confirmed" : batch.status, paymentStatus: "paid",
        callbackKey: randomBytes(24).toString("hex"), createdAt, updatedAt: paidAt });
      payments.push({ ...common, _id: id(6, index), orderId: id(5, index), valId: "DEMO-" + tranId,
        amount: totalAmount, currency: "BDT", cardType: "Demo payment", status: "VALID", createdAt: paidAt });
    }
    if (!historical) {
      const update = await Batch.updateOne({ _id: batch._id, availableKg: batch.totalKg, status: "open" },
        { $inc: { availableKg: -sold } }, { session });
      if (!update.modifiedCount) throw new Error("Demo stock changed");
    }
    await Order.insertMany(orders, { session });
    await Payment.insertMany(payments, { session });
    count += split;
  }
  return count;
}

export async function seed(origin: string, passwords: Record<string, string>) {
  await Promise.all([ensureUserIndex(), Crop.init(), Batch.init(), Order.init(), Payment.init()]);
  const now = Date.now();
  const users = people.map(([alias, name, district, farmName], i) => new User({
    _id: id(1, i), email: emails[i], name, district, farmName: farmName ?? "",
    role: alias === "admin" ? "admin" : farmName ? "operator" : "user",
    isVerified: i >= 1 && i <= 4, emailVerified: false,
    phone: "0170000" + String(i + 1).padStart(4, "0"),
    address: "Demo Road " + (i + 1) + ", " + district,
    createdAt: new Date(now - (60 - i) * day), updatedAt: new Date(now),
  }));
  const crops = produce.map(([slug, name, category, season, , , , , , , description], i) =>
    new Crop({ _id: id(2, i), name, category, season, description,
      image: new URL("/harvest/" + slug + ".webp", origin).href, createdAt: new Date(now - 40 * day) }));

  const batches = Array.from({ length: 24 }, (_, i) => {
    const n = i % produce.length;
    const crop = crops[n];
    const [, , , , month, price, minOrderKg, farm, first, second, description, packing] = produce[n];
    const operator = users[farm];
    const district = i < 12 ? first : second;
    const status = i === 22 ? "dispatched" : i === 18 ? "delivered" : "open";
    const totalKg = [800, 300, 600, 500, 1200, 400, 1500, 120, 150, 240, 350, 200][n] + (i >= 12 ? 50 : 0);
    return new Batch({
      _id: id(3, i), cropId: crop._id, cropName: crop.name, category: crop.category,
      title: district + " " + crop.name, description: description + " " + packing,
      district, image: crop.image, status, totalKg, minOrderKg,
      availableKg: status !== "open" || i === 2 || i === 9 ? 0 : totalKg,
      harvestDate: harvestDate(now, month, i, status !== "open"),
      pricePerKg: price + (i >= 12 ? Math.ceil(price * 0.08) : 0),
      deliveryCharge: n === 7 ? 180 : 60 + (i % 3) * 15,
      operatorName: operator.name, operatorEmail: operator.email, farmName: operator.farmName,
      createdAt: new Date(now - (30 - i) * day),
    });
  });

  // Hash outside the transaction to keep the write window short.
  const existing = new Set((await User.find({ _id: { $in: users.map(u => u._id) } })).map(u => u.id));
  const accounts: { _id: Types.ObjectId; userId: Types.ObjectId; accountId: string; providerId: string; password: string; createdAt: Date; updatedAt: Date }[] = [];
  for (const user of users) {
    if (existing.has(user.id)) continue;
    const password = passwords[user.email];
    if (!password) throw new Error("Missing demo credential");
    accounts.push({ _id: id(4, users.indexOf(user)), userId: user._id, accountId: user.id,
      providerId: "credential", password: await hashPassword(password),
      createdAt: new Date(now), updatedAt: new Date(now) });
  }

  return User.db.transaction(async session => {
    const freshUsers = users.filter(u => !existing.has(u.id));
    if (freshUsers.length) {
      await User.insertMany(freshUsers, { session });
      await User.db.collection("account").insertMany(accounts, { session });
    }
    const cropIds = await Crop.distinct("_id", { _id: { $in: crops.map(c => c._id) } }).session(session);
    const newCrops = crops.filter(c => !cropIds.some(key => String(key) === c.id));
    if (newCrops.length) await Crop.insertMany(newCrops, { session });
    const batchIds = await Batch.distinct("_id", { _id: { $in: batches.map(b => b._id) } }).session(session);
    const newBatches = batches.filter(b => !batchIds.some(key => String(key) === b.id));
    if (newBatches.length) await Batch.insertMany(newBatches, { session });
    const orders = await seedSales(session, now);
    return { users: freshUsers.length, crops: newCrops.length, batches: newBatches.length, orders, payments: orders };
  });
}

// Explicit deployment step. Match both the seed IDs and the original local
// paths so photos replaced through the application are left alone.
export async function publishImageUrls(origin: string) {
  const host = new URL(origin);
  if (host.protocol !== "https:") throw new Error("Use the HTTPS deployment origin");
  const paths = produce.map(([slug]) => "/harvest/" + slug + ".webp");
  const rewrite = (group: number, index: number, path: string) => ({
    updateOne: {
      filter: { _id: id(group, index), image: "http://localhost:5000" + path },
      update: { $set: { image: new URL(path, host).href } },
    },
  });
  return User.db.transaction(async session => {
    const crops = await Crop.bulkWrite(paths.map((path, i) => rewrite(2, i, path)), { session });
    const batches = await Batch.bulkWrite([...paths, ...paths].map((path, i) => rewrite(3, i, path)), { session });
    const orders = await Order.bulkWrite(saleBatches.map(i => {
      const path = paths[i % paths.length];
      return { updateMany: {
        filter: { batchId: id(3, i), tranId: /^de006b100000cafe0005/, image: "http://localhost:5000" + path },
        update: { $set: { image: new URL(path, host).href } }, timestamps: false,
      } };
    }), { session });
    return { crops: crops.modifiedCount, batches: batches.modifiedCount, orders: orders.modifiedCount };
  });
}
