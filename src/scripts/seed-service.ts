import { hashPassword } from "better-auth/crypto";
import { Types } from "mongoose";
import { Batch } from "../modules/batch/batch.model.js";
import { Crop } from "../modules/crop/crop.model.js";
import { User } from "../modules/user/user.model.js";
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

export async function seed(origin: string, passwords: Record<string, string>) {
  await Promise.all([User.init(), Crop.init(), Batch.init()]);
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
    return { users: freshUsers.length, crops: newCrops.length, batches: newBatches.length };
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
    return { crops: crops.modifiedCount, batches: batches.modifiedCount };
  });
}
